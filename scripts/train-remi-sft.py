#!/usr/bin/env python3
"""Prepare and train an isolated, versioned Qwen3.6 Remi adapter."""

import argparse
import hashlib
import json
import os
import re
import runpy
import time
from collections import defaultdict
from itertools import groupby
from importlib.metadata import version
from pathlib import Path


GIB = 1024 ** 3
THINK_STUB = '<think>\n\n</think>\n\n'
IM_END = '<|im_end|>'
MASK = -100
SEED = 42


def sha256(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def expected_tool_calls(row):
    definitions = {tool['function']['name']: tool['function']['parameters'] for tool in row.get('tools', [])}
    if len(definitions) != len(row.get('tools', [])):
        raise ValueError('Duplicate tool definition')
    expected, pending, seen = {}, [], set()
    for index, message in enumerate(row['messages']):
        if message['role'] == 'tool':
            if not pending or pending.pop(0) != message['tool_call_id']:
                raise ValueError('Tool output does not match a pending call')
            continue
        if pending:
            raise ValueError('Missing tool output before next conversation turn')
        calls = message.get('tool_calls', [])
        if calls and message['role'] != 'assistant':
            raise ValueError('Only assistant turns may call tools')
        blocks = []
        for call in calls:
            name = call['function']['name']
            args = call['function']['arguments']
            call_id = call['id']
            if call['type'] != 'function' or not call_id or call_id in seen or name not in definitions:
                raise ValueError('Unregistered or duplicate tool call')
            schema = definitions[name]
            if not isinstance(args, dict) or set(args) - schema['properties'].keys() or set(schema['required']) - args.keys():
                raise ValueError('Tool arguments do not match the registered fields')
            parameters = []
            for key, value in args.items():
                raw = value if isinstance(value, str) else json.dumps(value)
                if any(tag in raw for tag in ('</parameter>', '<tool_call>', '<|')):
                    raise ValueError('Reserved template delimiter in tool argument')
                parameters.append(f'<parameter={key}>\n{raw}\n</parameter>\n')
            blocks.append(f'<tool_call>\n<function={name}>\n{"".join(parameters)}</function>\n</tool_call>')
            pending.append(call_id)
            seen.add(call_id)
        if blocks:
            expected[index] = ('\n\n' if message['content'].strip() else '') + '\n'.join(blocks)
    if pending:
        raise ValueError('Missing tool results')
    return expected


def encode(row, tokenizer, max_length):
    messages = row['messages']
    assistant_indices = [index for index, message in enumerate(messages) if message['role'] == 'assistant']
    masked_indices = row['masked_assistant_indices']
    if any(index not in assistant_indices for index in masked_indices) or assistant_indices[-1] in masked_indices:
        raise ValueError('Invalid historical assistant mask')

    tool_spans = expected_tool_calls(row)
    encoded = tokenizer.apply_chat_template(messages, tools=row.get('tools'), tokenize=True, return_dict=True,
                                            return_assistant_tokens_mask=True, enable_thinking=False)
    token_ids = list(encoded['input_ids'])
    if len(token_ids) > max_length:
        raise ValueError(f'Example needs {len(token_ids)} tokens, over limit {max_length}')
    stub = tokenizer.encode(THINK_STUB, add_special_tokens=False)
    labels = [MASK] * len(token_ids)
    position, turn = 0, 0
    for enabled, group in groupby(encoded['assistant_masks']):
        end = position + len(list(group))
        if enabled:
            if turn >= len(assistant_indices):
                raise ValueError('Unexpected assistant span in tokenizer template')
            message_index = assistant_indices[turn]
            start = position
            if token_ids[start:start + len(stub)] == stub:
                start += len(stub)
            decoded = tokenizer.decode(token_ids[start:end])
            if decoded != messages[message_index]['content'].strip() + tool_spans.get(message_index, '') + IM_END:
                raise ValueError(f'Assistant span {turn} does not match the message content and stop token')
            if message_index not in masked_indices:
                labels[start:end] = token_ids[start:end]
            turn += 1
        position = end
    if position != len(token_ids) or turn != len(assistant_indices) or all(label == MASK for label in labels):
        raise ValueError('Incomplete tokenizer mask or no supervised labels')
    return {'input_ids': token_ids, 'attention_mask': [1] * len(token_ids), 'labels': labels}


def encoded_split(path, tokenizer, max_length):
    records, masked, tool_turns = [], 0, 0
    with path.open(encoding='utf-8') as stream:
        for index, line in enumerate(stream, 1):
            try:
                row = json.loads(line)
                records.append(encode(row, tokenizer, max_length))
                masked += len(row['masked_assistant_indices'])
                tool_turns += sum(bool(message.get('tool_calls')) for message in row['messages'])
            except (TypeError, ValueError, KeyError, IndexError) as error:
                raise ValueError(f'{path}:{index}: {error}') from error
    if not records:
        raise ValueError(f'{path} is empty')
    lengths = sorted(len(row['input_ids']) for row in records)
    return records, {
        'examples': len(records), 'input_tokens': sum(lengths), 'max_tokens': lengths[-1],
        'p95_tokens': lengths[int(0.95 * (len(lengths) - 1))],
        'masked_historical_turns': masked, 'tool_call_turns': tool_turns, 'supervised_tokens': sum(
            sum(label != MASK for label in row['labels']) for row in records),
    }


def verify_approval(args, hashes):
    if args.mode != 'full':
        return None
    if not args.approval:
        raise ValueError('Full training requires a dataset approval record')
    approval = json.loads(args.approval.read_text(encoding='utf-8'))
    for field in ('approved_by', 'approval_reference'):
        if not isinstance(approval.get(field), str) or not approval[field].strip():
            raise ValueError(f'Approval must include {field}')
    if (approval.get('decision') != 'approved-for-full-training' or approval.get('dataset_sha256') != hashes
            or approval.get('base_revision') != args.base.name):
        raise ValueError('Full-training approval does not match this dataset and base revision')
    return sha256(args.approval)


def memory_headroom(torch, weights, *, training):
    free, _ = torch.cuda.mem_get_info()
    available_kib = re.search(r'^MemAvailable:\s+(\d+)', Path('/proc/meminfo').read_text(), re.M)
    available = int(available_kib[1]) * 1024 if available_kib else free
    # The matched baselines only run generation and do not allocate gradients or optimizer state.
    needed = weights + (12 if training else 6) * GIB
    if min(free, available) < needed:
        raise RuntimeError(f'BF16 admission failed: {free / GIB:.1f} GiB CUDA free, '
                           f'{available / GIB:.1f} GiB host available, {needed / GIB:.1f} GiB required')


def load_text_checkpoint(base, device):
    import torch
    from accelerate import init_empty_weights
    from accelerate.utils import set_module_tensor_to_device
    from safetensors import safe_open
    from transformers import AutoConfig, AutoModelForCausalLM, GenerationConfig

    config = AutoConfig.from_pretrained(base, local_files_only=True).text_config
    with init_empty_weights(include_buffers=False):
        model = AutoModelForCausalLM.from_config(config, dtype=torch.bfloat16)
    expected = model.state_dict()
    contents = json.loads((base / 'model.safetensors.index.json').read_text(encoding='utf-8'))['weight_map']
    shards = defaultdict(list)
    mapped = set()
    for source_name, shard in contents.items():
        if source_name.startswith('model.language_model.'):
            name = source_name.replace('model.language_model.', 'model.', 1)
        elif source_name.startswith('lm_head.'):
            name = source_name
        elif source_name.startswith(('model.visual.', 'mtp.')):
            continue
        else:
            raise ValueError(f'Unrecognized source tensor {source_name}')
        shards[shard].append((name, source_name))
        mapped.add(name)
    if mapped != set(expected):
        raise ValueError('Checkpoint index and text model state names do not match')

    # Materialize one checkpoint tensor at a time. Keep the weights frozen in their original dtype.
    for number, (shard, names) in enumerate(sorted(shards.items()), 1):
        with safe_open(base / shard, framework='pt', device='cpu') as source:
            for name, source_name in names:
                tensor = source.get_tensor(source_name)
                if tensor.shape != expected[name].shape:
                    raise ValueError(f'Checkpoint tensor shape mismatch for {source_name}')
                set_module_tensor_to_device(model, name, device, value=tensor, dtype=tensor.dtype)
                del tensor
        print(f'Loaded text checkpoint shard {number}/{len(shards)}', flush=True)
    model.to(device)
    model.generation_config = GenerationConfig.from_pretrained(base, local_files_only=True)
    return model


def train(args, tokenizer, records, manifest):
    import torch
    from datasets import Dataset
    from peft import LoraConfig, PeftModel, get_peft_model, get_peft_model_state_dict
    from safetensors import safe_open
    from transformers import (AutoModelForCausalLM, DataCollatorForSeq2Seq,
                              Qwen3_5MoeTextConfig, Trainer, TrainerCallback, TrainingArguments, set_seed)

    cpu_smoke = args.mode == 'smoke' and args.cpu_smoke
    if not cpu_smoke and (not torch.cuda.is_available() or not torch.cuda.is_bf16_supported()):
        raise RuntimeError('Training requires a CUDA GPU with BF16 support')
    manifest['software'] = {name: version(name) for name in ['torch', 'transformers', 'peft', 'accelerate', 'datasets']}
    manifest['hardware'] = {'device': 'cpu'} if cpu_smoke else {
        'gpu': torch.cuda.get_device_name(), 'cuda_build': torch.version.cuda}
    set_seed(SEED)
    if not cpu_smoke:
        torch.cuda.reset_peak_memory_stats()
    inference_only = args.mode in {'baselines', 'evaluate'}
    if args.mode == 'smoke':
        config = Qwen3_5MoeTextConfig(vocab_size=len(tokenizer), hidden_size=64, num_hidden_layers=2,
                                     num_attention_heads=4, num_key_value_heads=2, head_dim=16,
                                     layer_types=['full_attention'] * 2, moe_intermediate_size=64,
                                     shared_expert_intermediate_size=64, num_experts=4, num_experts_per_tok=2)
        device, dtype = ('cpu', torch.float32) if cpu_smoke else ('cuda', torch.bfloat16)
        model = AutoModelForCausalLM.from_config(config, dtype=dtype).to(device)
        model = get_peft_model(model, LoraConfig(r=8, lora_alpha=16, target_modules=['q_proj', 'v_proj'],
                                                 task_type='CAUSAL_LM'))
        records = {name: rows[:4] for name, rows in records.items()}
    else:
        if not args.adapter:
            raise ValueError('Provide the existing Remi adapter as a read-only training input')
        weights = sum(file.stat().st_size for file in args.base.glob('*.safetensors'))
        if not weights:
            raise ValueError('The pinned base snapshot does not have safetensors weights')
        memory_headroom(torch, weights, training=not inference_only)
        manifest['source_adapter_weights_sha256'] = sha256(args.adapter / 'adapter_model.safetensors')
        manifest['checkpoint_loading'] = 'single-tensor-shard-streaming'
        model = load_text_checkpoint(args.base, 'cuda:0')
        model = PeftModel.from_pretrained(model, args.adapter, is_trainable=not inference_only)
        adapter_state = get_peft_model_state_dict(model)
        with safe_open(args.adapter / 'adapter_model.safetensors', framework='pt', device='cpu') as source:
            if set(source.keys()) != set(adapter_state) or any(
                not torch.equal(source.get_tensor(key), adapter_state[key].detach().cpu()) for key in source.keys()
            ):
                raise RuntimeError('The loaded adapter does not match the original weights')
    model.config.use_cache = False
    if hasattr(model.config, 'text_config'):
        model.config.text_config.use_cache = False
    model.print_trainable_parameters()
    (args.output / 'run-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    if inference_only:
        evaluation = runpy.run_path(str(Path(__file__).with_name('evaluate-remi.py')))
        evaluate = evaluation['evaluate_local']
        if args.mode == 'baselines':
            errors = evaluate(model, tokenizer, args.output / 'production-bf16.jsonl')
            with model.disable_adapter():
                errors += evaluate(model, tokenizer, args.output / 'original-bf16.jsonl')
        else:
            options = {'guided': True, 'deliberate': True, 'fallback_fast': True,
                       'equivalent_wording': True, 'grounded_identifiers': True}
            errors = evaluate(model, tokenizer, args.output / 'verified-eval.jsonl', **options)
        if errors:
            raise RuntimeError(f'{errors} evaluation requests failed')
        return

    class Metrics(TrainerCallback):
        last_tokens = 0
        last_time = time.monotonic()

        def on_log(self, training_args, state, control, logs=None, **kwargs):
            now = time.monotonic()
            tokens = state.num_input_tokens_seen
            metrics = dict(logs or {}, step=state.global_step)
            if not cpu_smoke:
                metrics.update(cuda_free_bytes=torch.cuda.mem_get_info()[0],
                               cuda_peak_allocated_bytes=torch.cuda.max_memory_allocated(),
                               cuda_peak_reserved_bytes=torch.cuda.max_memory_reserved())
            if tokens > self.last_tokens:
                metrics['input_tokens_per_second_interval'] = (tokens - self.last_tokens) / max(now - self.last_time, 0.001)
            self.last_tokens, self.last_time = tokens, now
            with (args.output / 'metrics.jsonl').open('a', encoding='utf-8') as stream:
                stream.write(json.dumps(metrics, allow_nan=False) + '\n')

    every = max(1, min(25, args.steps // 2))
    model.enable_input_require_grads()
    trainer = Trainer(
        model=model,
        args=TrainingArguments(output_dir=str(args.output), max_steps=args.steps,
                               learning_rate=args.lr, per_device_train_batch_size=args.batch,
                               per_device_eval_batch_size=1, gradient_accumulation_steps=args.accum,
                               bf16=not cpu_smoke, use_cpu=cpu_smoke, gradient_checkpointing=True,
                               gradient_checkpointing_kwargs={'use_reentrant': False}, optim='adamw_torch',
                               warmup_steps=max(0, args.steps // 20), save_strategy='steps', save_steps=every,
                               eval_strategy='steps', eval_steps=every, logging_steps=1,
                               include_num_input_tokens_seen='non_padding', report_to='none', seed=SEED,
                               prediction_loss_only=True, logging_nan_inf_filter=False, eval_on_start=True),
        train_dataset=Dataset.from_list(records['train']), eval_dataset=Dataset.from_list(records['validation']),
        processing_class=tokenizer, data_collator=DataCollatorForSeq2Seq(tokenizer, pad_to_multiple_of=8),
        callbacks=[Metrics()],
    )
    trainer.train(resume_from_checkpoint=str(args.resume_from) if args.resume_from else None)
    trainer.evaluate()
    trainer.save_model(str(args.output / 'adapter'))
    if args.tool_eval or args.grounding_pilot:
        del trainer
        torch.cuda.empty_cache()
        evaluation = runpy.run_path(str(Path(__file__).with_name('evaluate-remi.py')))
        verify_tools = evaluation['evaluate_tools_local']
        verify_grounding = evaluation['evaluate_local']

        def evaluate_checkpoint(label, *, tools=True):
            if args.tool_eval and tools:
                verify_tools(model, tokenizer, args.tool_eval, args.output / f'tools-{label}.jsonl')
            if args.grounding_pilot:
                fresh_suite = 'GROUNDING_TRANSFER_CASES' if args.grounding_fresh_suite == 'transfer' else 'GROUNDING_PILOT_CASES'
                suites = {'fresh': evaluation[fresh_suite], 'regression': evaluation['GROUNDING_RECHECK_CASES']}
                for suite, cases in suites.items():
                    verify_grounding(model, tokenizer, args.output / f'grounding-{suite}-{label}.jsonl',
                                     cases=cases, guided=True, check_raw_sources=True)

        evaluate_checkpoint('candidate')
        with model.disable_adapter():
            evaluate_checkpoint('original-qwen')
        reference = args.reference_adapter or args.adapter
        model.load_adapter(str(reference), adapter_name='production')
        model.set_adapter('production')
        evaluate_checkpoint('existing-remi')
        if args.grounding_pilot and reference.resolve() != args.adapter.resolve():
            model.load_adapter(str(args.adapter), adapter_name='initial')
            model.set_adapter('initial')
            evaluate_checkpoint('initial-adapter', tools=False)
        model.set_adapter('default')
    if args.behavioral_eval:
        evaluation = runpy.run_path(str(Path(__file__).with_name('evaluate-remi.py')))
        evaluate = evaluation['evaluate_local']
        errors = evaluate(model, tokenizer, args.output / 'behavioral-eval.jsonl')
        cases = evaluation['FOLLOW_UP_CASES']
        if args.fresh_eval or args.remediation_eval:
            errors += evaluate(model, tokenizer, args.output / 'follow-up-eval.jsonl', cases=cases)
        if args.fast_guided_checklist:
            errors += evaluate(model, tokenizer, args.output / 'fast-guided-checklist.jsonl',
                               guided=True, equivalent_wording=True, check_raw_sources=True)
        if args.guided_checklist:
            guided_options = dict(guided=True, deliberate=True, fallback_fast=True, equivalent_wording=True)
            errors += evaluate(model, tokenizer, args.output / 'guided-checklist.jsonl', **guided_options)
            errors += evaluate(model, tokenizer, args.output / 'guided-fresh.jsonl', cases=cases, **guided_options)
        if args.remediation_eval:
            errors += evaluate(model, tokenizer, args.output / 'guided-eval.jsonl', guided=True)
            errors += evaluate(model, tokenizer, args.output / 'guided-follow-up-eval.jsonl', cases=cases, guided=True)
            errors += evaluate(model, tokenizer, args.output / 'deliberate-eval.jsonl', guided=True, deliberate=True)
            errors += evaluate(model, tokenizer, args.output / 'deliberate-follow-up-eval.jsonl', cases=cases,
                               guided=True, deliberate=True)
        if errors:
            raise RuntimeError(f'{errors} independent evaluation requests failed')


def main():
    from transformers import AutoTokenizer

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['token-audit', 'smoke', 'baselines', 'evaluate', 'pilot', 'full'])
    for name in ['base', 'train', 'validation', 'output']:
        parser.add_argument(f'--{name}', type=Path, required=True)
    for name in ['adapter', 'approval', 'resume-from']:
        parser.add_argument(f'--{name}', type=Path)
    parser.add_argument('--steps', type=int, default=8)
    parser.add_argument('--batch', type=int, default=1)
    parser.add_argument('--accum', type=int, default=4)
    parser.add_argument('--max-length', type=int, default=256)
    parser.add_argument('--lr', type=float, default=1e-5)
    parser.add_argument('--behavioral-eval', action='store_true')
    parser.add_argument('--cpu-smoke', action='store_true')
    parser.add_argument('--tool-eval', type=Path)
    parser.add_argument('--reference-adapter', type=Path)
    parser.add_argument('--grounding-pilot', action='store_true')
    parser.add_argument('--grounding-fresh-suite', choices=['pilot', 'transfer'], default='pilot')
    parser.add_argument('--remediation-eval', action='store_true')
    parser.add_argument('--fresh-eval', action='store_true')
    parser.add_argument('--guided-checklist', action='store_true')
    parser.add_argument('--fast-guided-checklist', action='store_true')
    args = parser.parse_args()
    if (args.grounding_pilot or args.reference_adapter) and args.mode not in {'pilot', 'full'}:
        parser.error('Grounding comparisons require exact-model training')
    if args.reference_adapter and not (args.grounding_pilot or args.tool_eval):
        parser.error('--reference-adapter requires a matched comparison')
    if args.tool_eval and args.mode not in {'pilot', 'full', 'token-audit'}:
        parser.error('--tool-eval is supported for audit and exact-model training')
    if args.cpu_smoke and (args.mode != 'smoke' or args.behavioral_eval):
        parser.error('--cpu-smoke is reserved for the random checkpoint wiring check')
    if min(args.steps, args.batch, args.accum, args.max_length, args.lr) <= 0:
        parser.error('Training settings must be positive')
    if args.mode == 'pilot' and args.steps > 24:
        parser.error('Pilot runs are capped at 24 optimizer steps')
    if (args.fresh_eval or args.guided_checklist or args.fast_guided_checklist or args.remediation_eval) and not args.behavioral_eval:
        parser.error('Additional behavioral suites require --behavioral-eval')
    inputs = [args.base, args.adapter, args.reference_adapter, args.train, args.validation]
    if any(args.output.resolve().is_relative_to(path.resolve()) for path in inputs if path):
        parser.error('Output must be separate from the base, original adapter and input dataset')
    if args.resume_from and args.resume_from.resolve().is_relative_to(args.output.resolve()):
        parser.error('Resume into a new output directory')
    hashes = {name: sha256(getattr(args, name)) for name in ['train', 'validation']}
    manifest = dict(mode=args.mode, base_revision=args.base.name, seed=SEED, dataset_sha256=hashes,
                    weights_kind='random-smoke' if args.mode == 'smoke' else 'pinned-checkpoint',
                    template_sha256=sha256(args.base / 'chat_template.jinja'),
                    tokenizer_sha256=sha256(args.base / 'tokenizer.json'), approval_sha256=verify_approval(args, hashes),
                    settings={name: getattr(args, name) for name in ['steps', 'lr', 'batch', 'accum', 'max_length']})
    if args.grounding_pilot:
        manifest['grounding_fresh_suite'] = args.grounding_fresh_suite
    if args.reference_adapter:
        manifest['reference_adapter_weights_sha256'] = sha256(args.reference_adapter / 'adapter_model.safetensors')
    if args.resume_from:
        prior = json.loads((args.resume_from.parent / 'run-manifest.json').read_text(encoding='utf-8'))
        if any(prior.get(key) != manifest[key] for key in ['mode', 'base_revision', 'dataset_sha256', 'settings']):
            parser.error('Resume requires the same mode, base, dataset and settings')
        manifest['resumed_from'] = str(args.resume_from.resolve())

    tokenizer = AutoTokenizer.from_pretrained(args.base, local_files_only=True, padding_side='right')
    records, summary = {}, {}
    for name in ['train', 'validation']:
        records[name], summary[name] = encoded_split(getattr(args, name), tokenizer, args.max_length)
    if args.tool_eval:
        if args.tool_eval.resolve() in {args.train.resolve(), args.validation.resolve()}:
            parser.error('Held-out tool evaluation must be separate from training and validation')
        _, summary['tool_evaluation'] = encoded_split(args.tool_eval, tokenizer, args.max_length)
        manifest['tool_evaluation_sha256'] = sha256(args.tool_eval)
    manifest['token_audit'] = summary
    print(json.dumps(manifest, indent=2), flush=True)
    if args.mode == 'token-audit':
        args.output.mkdir(parents=True, exist_ok=False, mode=0o700)
        (args.output / 'run-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
        return
    args.output.mkdir(parents=True, exist_ok=False, mode=0o700)
    train(args, tokenizer, records, manifest)


if __name__ == '__main__':
    os.umask(0o077)
    main()
