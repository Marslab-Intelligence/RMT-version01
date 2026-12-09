#!/usr/bin/env python3
"""Run one resumable epoch over the full Remi corpus on a workstation CUDA GPU."""

import argparse
from functools import partial
import importlib.util
import hashlib
import json
from pathlib import Path
import re

import torch
from datasets import Dataset
from peft import PeftModel
from torch.nn.functional import cross_entropy
from torch.utils.checkpoint import checkpoint
from transformers import AutoModelForCausalLM, AutoTokenizer, DataCollatorForSeq2Seq, Trainer, TrainingArguments
from transformers.trainer_pt_utils import get_length_grouped_indices

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('remi_local_rmt', Path(__file__).with_name('train-remi-local-rmt.py'))
LOCAL = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(LOCAL)
PROBE_IDS = {'test-00038', 'test-00078', 'test-00116', 'test-00247', 'test-00250', 'test-00459'}


def read_records(path):
    with path.open(encoding='utf-8') as stream:
        return [json.loads(line) for line in stream]


def tensor_records(records, tokenizer):
    examples = []
    for record in records:
        tokens, start = LOCAL.encode(record, tokenizer)
        ids = tokens.tolist()
        examples.append({
            'input_ids': ids, 'attention_mask': [1] * len(ids),
            'labels': [-100] * start + ids[start:],
        })
    return examples


class AnswerTrainer(Trainer):
    def _load_from_checkpoint(self, resume_from_checkpoint, model=None):
        target = self.model if model is None else model
        trainability = {name: parameter.requires_grad for name, parameter in target.named_parameters()}
        super()._load_from_checkpoint(resume_from_checkpoint, target)
        for name, parameter in target.named_parameters():
            parameter.requires_grad_(trainability[name])

    def compute_loss(self, model, inputs, return_outputs=False, num_items_in_batch=None):
        labels = inputs['labels'][:, 1:]
        supervised = labels.ne(-100)
        decoder = model.get_base_model()
        # Length grouping keeps normal batches small. Recompute activations for the longest batches.
        for layer in self.checkpoint_layers:
            layer.gradient_checkpointing = inputs['input_ids'].numel() > 1800
        outputs = decoder.model(input_ids=inputs['input_ids'], attention_mask=inputs['attention_mask'], use_cache=False)
        hidden = outputs.last_hidden_state[:, :-1][supervised]
        targets = labels[supervised]

        def chunk_loss(states, answers):
            return cross_entropy(decoder.lm_head(states).float(), answers, reduction='sum')

        losses = []
        for states, answers in zip(hidden.split(64), targets.split(64), strict=True):
            loss = (checkpoint(chunk_loss, states, answers, use_reentrant=False) if model.training
                    else chunk_loss(states, answers))
            losses.append(loss)
        count = targets.numel() if num_items_in_batch is None else num_items_in_batch
        result = torch.stack(losses).sum() / count
        return (result, {'loss': result}) if return_outputs else result


def save_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', type=Path)
    parser.add_argument('--dataset', type=Path, default=ROOT / 'datasets/remi-complex-v1')
    parser.add_argument('--base', type=Path)
    parser.add_argument('--adapter', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--resume-from', type=Path)
    parser.add_argument('--batch', type=int)
    parser.add_argument('--layers', type=int)
    parser.add_argument('--save-steps', type=int)
    parser.add_argument('--smoke-rows', type=int)
    args = parser.parse_args()

    config = json.loads(args.config.read_text(encoding='utf-8')) if args.config else {}
    args.base = args.base or ROOT / config.get('checkpoint_base', 'ml/models/Qwen3-0.6B')
    args.adapter = args.adapter or ROOT / config.get('starting_adapter', 'ml/checkpoints/remi-complex-v1-local/adapter')
    args.batch = args.batch if args.batch is not None else config.get('batch', 6)
    args.layers = args.layers if args.layers is not None else config.get('trainable_decoder_layers', 8)
    args.save_steps = args.save_steps if args.save_steps is not None else config.get('checkpoint_steps', 100)
    expected_rows = config.get('expected_training_rows', 10_000)
    lr = config.get('learning_rate', 3e-5)
    vram_fraction = config.get('vram_budget_fraction', 0.82)
    if min(args.batch, args.layers, args.save_steps, expected_rows, lr) <= 0 or (args.smoke_rows is not None and args.smoke_rows <= 0):
        parser.error('Training settings must be positive.')
    if config.get('epochs', 1) != 1 or config.get('precision', 'bf16') != 'bf16' or not 0 < vram_fraction <= 1:
        parser.error('Use one BF16 epoch and a valid VRAM fraction.')
    if not torch.cuda.is_available() or not torch.cuda.is_bf16_supported():
        parser.error('The full local runner needs a CUDA GPU with BF16 support.')
    output = args.output.resolve()
    if any(output.is_relative_to(path.resolve()) for path in (args.dataset, args.base, args.adapter)):
        parser.error('Use a separate output directory.')
    if args.resume_from and args.resume_from.resolve().parent != output:
        parser.error('Resume from a checkpoint in the same output directory.')
    output.mkdir(parents=True, exist_ok=bool(args.resume_from))
    torch.set_num_threads(4)
    torch.manual_seed(42)
    torch.cuda.set_per_process_memory_fraction(vram_fraction)

    train_path = args.dataset / 'train.jsonl'
    validation_path = args.dataset / 'validation.jsonl'
    test_path = args.dataset / 'test.jsonl'
    train = read_records(train_path)
    if not args.smoke_rows and len(train) != expected_rows:
        parser.error(f'Expected the complete {expected_rows:,}-example training split, got {len(train)}.')
    validation = LOCAL.balanced(read_records(validation_path), 12 if args.smoke_rows else config.get('validation_limit', 40))
    test = read_records(test_path)
    held_out = LOCAL.balanced(test, 12 if args.smoke_rows else config.get('held_out_limit', 48), seed=52)
    probes = [row for row in test if row['id'] in PROBE_IDS] if not args.smoke_rows else []
    if args.smoke_rows:
        tool_rows = [row for row in train if row.get('tools')]
        train = LOCAL.balanced([row for row in train if not row.get('tools')], args.smoke_rows - 1) + tool_rows[:1]

    tokenizer = AutoTokenizer.from_pretrained(args.adapter, local_files_only=True, padding_side='right')
    encoded = {split: tensor_records(records, tokenizer) for split, records in
               (('train', train), ('validation', validation), ('test', held_out))}
    accumulation = 1 if args.smoke_rows else config.get('gradient_accumulation', 2)
    order = get_length_grouped_indices(
        [len(row['input_ids']) for row in encoded['train']], args.batch * accumulation,
        generator=torch.Generator().manual_seed(42),
    )
    order_digest = hashlib.sha256('\n'.join(train[i]['id'] for i in order).encode()).hexdigest()
    print(f'Encoded {len(train)} training rows, including {sum(bool(row.get("tools")) for row in train)} tool transcripts.', flush=True)
    base = AutoModelForCausalLM.from_pretrained(args.base, local_files_only=True, dtype=torch.bfloat16,
                                                attn_implementation='sdpa')
    model = PeftModel.from_pretrained(base, args.adapter, is_trainable=True, local_files_only=True)
    layer_count = model.config.num_hidden_layers
    if args.layers > layer_count:
        parser.error(f'At most {layer_count} decoder layers can be trained.')
    first_layer = layer_count - args.layers
    for name, parameter in model.named_parameters():
        layer = re.search(r'\.layers\.(\d+)\.', name)
        if parameter.requires_grad and (not layer or int(layer[1]) < first_layer):
            parameter.requires_grad_(False)
    model.config.use_cache = False
    model.print_trainable_parameters()

    manifest = {
        'base': str(args.base), 'starting_adapter': str(args.adapter),
        'starting_adapter_sha256': LOCAL.digest(args.adapter / 'adapter_model.safetensors'),
        'dataset_sha256': {path.stem: LOCAL.digest(path) for path in (train_path, validation_path, test_path)},
        'train_examples': len(train), 'train_tool_transcripts': sum(bool(row.get('tools')) for row in train),
        'validation_examples': len(validation), 'held_out_examples': len(held_out),
        'trainable_decoder_layers': list(range(first_layer, layer_count)),
        'batch': args.batch, 'gradient_accumulation': accumulation, 'training_order_sha256': order_digest,
        'epochs': 1, 'torch': torch.__version__, 'device': torch.cuda.get_device_name(),
    }
    if args.config:
        manifest['configuration_sha256'] = LOCAL.digest(args.config)
    plan_file = output / 'training-plan.json'
    if args.resume_from:
        if json.loads(plan_file.read_text(encoding='utf-8')) != manifest:
            parser.error('The resumed configuration must match the original run.')
    else:
        save_json(plan_file, manifest)

    trainer = AnswerTrainer(
        model=model,
        args=TrainingArguments(
            output_dir=str(output), num_train_epochs=1, learning_rate=lr,
            per_device_train_batch_size=args.batch, per_device_eval_batch_size=min(args.batch, 4),
            gradient_accumulation_steps=manifest['gradient_accumulation'], bf16=True,
            warmup_steps=0 if args.smoke_rows else 40, optim='adamw_torch_fused',
            train_sampling_strategy='sequential', include_num_input_tokens_seen='non_padding',
            eval_strategy='no', save_strategy='steps', save_steps=args.save_steps, save_total_limit=2,
            logging_steps=1 if args.smoke_rows else 10, prediction_loss_only=True,
            report_to='none', seed=42, remove_unused_columns=False, disable_tqdm=True,
        ),
        train_dataset=Dataset.from_list(encoded['train']).select(order),
        eval_dataset=Dataset.from_list(encoded['validation']),
        data_collator=DataCollatorForSeq2Seq(tokenizer, pad_to_multiple_of=8), processing_class=tokenizer,
    )
    trainer.checkpoint_layers = model.get_base_model().model.layers[first_layer:]
    for layer in trainer.checkpoint_layers:
        layer._gradient_checkpointing_func = partial(checkpoint, use_reentrant=False)
    if not args.resume_from:
        manifest['baseline'] = {'validation': trainer.evaluate(), 'held_out': trainer.evaluate(
            Dataset.from_list(encoded['test']), metric_key_prefix='held_out')}
        save_json(output / 'baseline-loss.json', manifest['baseline'])
        if probes:
            save_json(output / 'baseline-probes.json', LOCAL.generate_sample(model, tokenizer, probes, 76))
    else:
        manifest['baseline'] = json.loads((output / 'baseline-loss.json').read_text(encoding='utf-8'))
    trainer.train(resume_from_checkpoint=str(args.resume_from) if args.resume_from else None)
    trainer.save_model(str(output / 'adapter'))
    torch.cuda.empty_cache()
    manifest['candidate_adapter_sha256'] = LOCAL.digest(output / 'adapter/adapter_model.safetensors')
    manifest['candidate'] = {'validation': trainer.evaluate(), 'held_out': trainer.evaluate(
        Dataset.from_list(encoded['test']), metric_key_prefix='held_out')}
    if probes:
        save_json(output / 'candidate-probes.json', LOCAL.generate_sample(model, tokenizer, probes, 76))
    manifest['optimizer_steps'] = trainer.state.global_step
    manifest['completed_epochs'] = trainer.state.epoch
    manifest['processed_input_tokens'] = trainer.state.num_input_tokens_seen
    manifest['expected_input_tokens'] = sum(len(row['input_ids']) for row in encoded['train'])
    if manifest['processed_input_tokens'] != manifest['expected_input_tokens']:
        raise RuntimeError('The trainer token count does not match the one-epoch input audit.')
    save_json(output / 'run-manifest.json', manifest)


if __name__ == '__main__':
    main()
