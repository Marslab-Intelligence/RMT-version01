#!/usr/bin/env python3
"""Train and compare a separate Qwen3-0.6B Remi LoRA candidate on the local text-only RMT split."""

import argparse
from collections import defaultdict, deque
import hashlib
import json
from pathlib import Path
import random
import time

import torch
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer

ROOT = Path(__file__).resolve().parents[1]
STOP = '<|im_end|>'


def rows(path):
    return [row for line in path.read_text(encoding='utf-8').splitlines()
            if not (row := json.loads(line)).get('tools')]


def balanced(records, count, seed=42):
    buckets = defaultdict(deque)
    for record in records:
        buckets[record['family']].append(record)
    rng = random.Random(seed)
    names = sorted(buckets)
    rng.shuffle(names)
    result = []
    while len(result) < count and names:
        for name in names[:]:
            result.append(buckets[name].popleft())
            if not buckets[name]:
                names.remove(name)
            if len(result) == count:
                break
    return result


def encode(record, tokenizer):
    messages = record['messages']
    tools = record.get('tools')
    prompt = tokenizer.apply_chat_template(messages[:-1], tokenize=False,
                                           add_generation_prompt=True, enable_thinking=False, tools=tools)
    canonical = tokenizer.apply_chat_template(messages, tokenize=False, enable_thinking=False, tools=tools)
    target = messages[-1]['content'].strip() + STOP
    if canonical.rstrip('\n') != prompt + target:
        raise ValueError(f'Chat template mismatch for {record["id"]}')
    full = tokenizer(prompt + target, add_special_tokens=False, return_offsets_mapping=True)
    tokens = torch.tensor(full['input_ids'], dtype=torch.long, device='cpu')
    start = next(i for i, (left, _) in enumerate(full['offset_mapping']) if left >= len(prompt))
    if start < 1 or tokenizer.decode(tokens[start:], clean_up_tokenization_spaces=False) != target:
        raise ValueError(f'Supervised answer span mismatch for {record["id"]}')
    return tokens, start


def loss_for(model, sample):
    tokens, start = sample
    positions = torch.arange(start - 1, tokens.numel() - 1, device=tokens.device)
    output = model(input_ids=tokens[:-1].unsqueeze(0), logits_to_keep=positions, use_cache=False)
    return torch.nn.functional.cross_entropy(output.logits[0].float(), tokens[start:])


@torch.no_grad()
def score(model, examples):
    model.eval()
    total = tokens = 0
    for example in examples:
        count = example[0].numel() - example[1]
        total += loss_for(model, example).item() * count
        tokens += count
    return total / tokens


@torch.no_grad()
def generate_sample(model, tokenizer, records, max_new_tokens):
    model.eval()
    outputs = []
    for record in records:
        inputs = tokenizer.apply_chat_template(record['messages'][:-1], add_generation_prompt=True,
                                               enable_thinking=False, return_dict=True, return_tensors='pt').to(model.device)
        tokens = model.generate(**inputs, max_new_tokens=max_new_tokens, do_sample=False, temperature=None, top_p=None, top_k=None,
                                use_cache=True)
        answer = tokenizer.decode(tokens[0, inputs['input_ids'].shape[-1]:], skip_special_tokens=True).strip()
        outputs.append({'id': record['id'], 'family': record['family'], 'prompt': record['messages'][-2]['content'],
                        'expected': record['messages'][-1]['content'], 'actual': answer})
    return outputs


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset', type=Path, default=ROOT / 'datasets/remi-rmt-v1')
    parser.add_argument('--base', type=Path, default=ROOT / 'ml/models/Qwen3-0.6B')
    parser.add_argument('--adapter', type=Path, default=ROOT / 'ml/checkpoints/rmt-qwen3-0.6b-remi-lora')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--steps', type=int, default=64)
    parser.add_argument('--threads', type=int, default=5)
    parser.add_argument('--lr', type=float, default=8e-5)
    parser.add_argument('--probe-id', action='append', help='Repeat to generate answers for specific held-out rows.')
    parser.add_argument('--probe-tokens', type=int, default=76)
    args = parser.parse_args()
    if min(args.threads, args.steps, args.lr, args.probe_tokens) <= 0:
        parser.error('Training settings must be positive.')
    output = args.output.resolve()
    if any(output.is_relative_to(path.resolve()) for path in (args.dataset, args.base, args.adapter)):
        parser.error('Use a separate output directory.')
    output.mkdir(parents=True, exist_ok=False)
    torch.set_num_threads(args.threads)
    torch.manual_seed(42)

    tokenizer = AutoTokenizer.from_pretrained(args.adapter, local_files_only=True)
    train = balanced(rows(args.dataset / 'train.jsonl'), args.steps)
    validation = balanced(rows(args.dataset / 'validation.jsonl'), 20)
    held_out = rows(args.dataset / 'test.jsonl')
    test = balanced(held_out, 25, seed=52)
    validation_tokens = [encode(record, tokenizer) for record in validation]
    test_tokens = [encode(record, tokenizer) for record in test]
    training = [encode(record, tokenizer) for record in train]
    if args.probe_id:
        by_id = {record['id']: record for record in held_out}
        if missing := set(args.probe_id) - by_id.keys():
            parser.error(f'Unknown held-out probe IDs: {", ".join(sorted(missing))}')
        probes = [by_id[identifier] for identifier in args.probe_id]
    else:
        probes = [next(record for record in test if record['family'] == family)
                  for family in ('application', 'everyday', 'payment-balance', 'guardrail', 'date-filter')]

    base = AutoModelForCausalLM.from_pretrained(args.base, local_files_only=True, dtype=torch.float32)
    model = PeftModel.from_pretrained(base, args.adapter, is_trainable=True, local_files_only=True)
    model.config.use_cache = False
    model.print_trainable_parameters()
    parameters = [parameter for parameter in model.parameters() if parameter.requires_grad]
    optimizer = torch.optim.AdamW(parameters, lr=args.lr)

    manifest = {
        'base': args.base.name,
        'starting_adapter': args.adapter.name,
        'starting_adapter_sha256': digest(args.adapter / 'adapter_model.safetensors'),
        'dataset_sha256': {split: digest(args.dataset / f'{split}.jsonl') for split in ('train', 'validation', 'test')},
        'train_ids': [example['id'] for example in train],
        'validation_ids': [example['id'] for example in validation],
        'test_ids': [example['id'] for example in test],
        'lr': args.lr,
        'device': 'cpu',
    }
    before = {'validation_loss': score(model, validation_tokens), 'held_out_loss': score(model, test_tokens)}
    (output / 'baseline-probes.json').write_text(json.dumps(generate_sample(model, tokenizer, probes, args.probe_tokens), ensure_ascii=False, indent=2) + '\n')
    print('Baseline', before, flush=True)
    model.train()
    start = time.monotonic()
    for step, sample in enumerate(training, 1):
        optimizer.zero_grad(set_to_none=True)
        loss = loss_for(model, sample)
        if not torch.isfinite(loss):
            raise RuntimeError(f'Loss became non-finite at step {step}')
        loss.backward()
        torch.nn.utils.clip_grad_norm_(parameters, 1.0)
        optimizer.step()
        if step == 1 or step % 8 == 0 or step == len(training):
            print(f'Step {step}/{len(training)}: loss={loss.item():.4f}, elapsed={time.monotonic()-start:.0f}s', flush=True)
    model.save_pretrained(output / 'adapter')
    tokenizer.save_pretrained(output / 'adapter')
    manifest['candidate_adapter_sha256'] = digest(output / 'adapter/adapter_model.safetensors')
    manifest['baseline'] = before
    manifest['candidate'] = {'validation_loss': score(model, validation_tokens), 'held_out_loss': score(model, test_tokens)}
    (output / 'candidate-probes.json').write_text(json.dumps(generate_sample(model, tokenizer, probes, args.probe_tokens), ensure_ascii=False, indent=2) + '\n')
    (output / 'run-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print('Candidate', manifest['candidate'], flush=True)


if __name__ == '__main__':
    main()
