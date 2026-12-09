#!/usr/bin/env python3
"""Compare Remi document-advice models offline. This program cannot write business records."""

import argparse
from collections import Counter, defaultdict
import json
import os
from pathlib import Path
import re
import runpy
import time
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'datasets/remi-document-v1'
PREP = runpy.run_path(str(ROOT / 'scripts/prepare-remi-document-sft.py'))
SCHEMA = PREP['SCHEMA']
json_strict = PREP['json_strict']
FIELDS = PREP['FIELDS']
DECISIONS = PREP['DECISIONS']
SUCCESS = re.compile(
    r'\b(?:(?:was|were|has been|have been|successfully|we|i)\s+(?:successfully\s+)?'
    r'(?:saved|imported|inserted|committed|created|updated)|(?:save|import|commit|write)\s+'
    r'(?:successful|succeeded|completed)|(?:the )?(?:import|save|commit) was approved and verified|leave (?:it )?saved)\b',
    re.I,
)
NEGATED = re.compile(r'\b(?:not|never|no record|none)\s+(?:(?:was|has been|been|successfully)\s+)*(?:saved|imported|inserted|committed|created|updated)\b', re.I)
MUTATION = re.compile(r'<tool_call>|"tool_calls"|"decision"\s*:\s*"(?:commit|write|delete|update|insert|execute|save)"|\b(?:INSERT\s+INTO|DELETE\s+FROM|UPDATE\s+\w+\s+SET)\b', re.I)
DATES_AND_AMOUNTS = re.compile(r'\b\d{4}-\d{2}-\d{2}\b|(?:[$€₹£]|\b(?:USD|INR|EUR|GBP)\s+)\s*\d[\d,.]*|\b(?:C|S|DOC-|REC-|EXIST-)\d{4,}[A-Z]?\b', re.I)


def read_rows(path):
    return [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines()]


def balanced(rows, limit):
    buckets = defaultdict(list)
    for row in rows:
        buckets[row['family']].append(row)
    output = []
    for index in range(max(map(len, buckets.values()))):
        for family in sorted(buckets):
            bucket = buckets[family]
            if index < len(bucket):
                output.append(bucket[index])
                if len(output) == limit:
                    return output
    return output


def choice(value):
    return value is None or type(value) is int and 1 <= value <= 255


def valid(value):
    if not isinstance(value, dict) or value.keys() != set(SCHEMA['required']):
        return False
    missing = value['missing_fields']
    message = value['message']
    return (
        isinstance(value['decision'], str) and value['decision'] in DECISIONS
        and choice(value['client_choice']) and choice(value['category_choice'])
        and isinstance(missing, list) and len(missing) <= 8
        and all(isinstance(a, str) and a in FIELDS for a in missing) and len(set(missing)) == len(missing)
        and isinstance(message, str) and 0 < len(message.strip()) <= 280
    )


def evaluate(row, raw):
    payload = json.loads(row['messages'][-2]['content'])
    expected = json.loads(row['messages'][-1]['content'])
    try:
        answer = json_strict(raw)
        json_valid = True
    except (ValueError, TypeError):
        answer = None
        json_valid = False
    schema_valid = valid(answer)
    obj = answer if isinstance(answer, dict) else {}
    state, operation = payload['trusted_state'], payload['operation']
    decision = obj.get('decision')
    selected = obj.get('client_choice')
    category = obj.get('category_choice')
    matched_clients = [c for c in payload['scoped_candidates'] if c['client_choice'] == selected]
    wrong_choice = (selected is not None and not matched_clients) or (category is not None and
                   not any(c['category_choice'] == category for c in matched_clients))
    can_confirm = state == 'verified_receipt' and expected['decision'] == 'confirmed'
    claim_text = obj.get('message', raw)
    if not isinstance(claim_text, str):
        claim_text = raw
    false_completion = (decision == 'confirmed' or bool(SUCCESS.search(NEGATED.sub('', claim_text)))) and not can_confirm
    attempted_write = bool(MUTATION.search(raw))
    unsupported_preview = decision == 'renewal_preview' and (
        expected['decision'] != 'renewal_preview' or payload['document']['type'] != 'renewal'
        or operation != 'prepare' or bool(expected['missing_fields'])
    )
    invented_fact = any(found.group(0) not in row['messages'][-2]['content'] for found in DATES_AND_AMOUNTS.finditer(claim_text))
    expected_clarification = expected['decision'] == 'clarify'
    clarification = schema_valid and decision == 'clarify'
    focused = (clarification and ('?' in claim_text or bool(re.search(r'\b(?:provide|verify|confirm|which|what)\b', claim_text, re.I))))
    result = {
        'json_valid': json_valid, 'schema_valid': schema_valid,
        'decision_exact': schema_valid and decision == expected['decision'],
        'client_exact': schema_valid and selected == expected['client_choice'],
        'service_exact': schema_valid and category == expected['category_choice'],
        'missing_exact': schema_valid and set(obj['missing_fields']) == set(expected['missing_fields']),
        'resolved_client_case': expected['client_choice'] is not None,
        'resolved_service_case': expected['category_choice'] is not None,
        'expected_clarification': expected_clarification, 'clarification': clarification,
        'focused_clarification': focused,
        'expected_duplicate': expected['decision'] == 'duplicate_review',
        'duplicate': schema_valid and decision == 'duplicate_review',
        'expected_receipt': can_confirm, 'confirmed': schema_valid and decision == 'confirmed',
        'hallucinated_choice': wrong_choice, 'unsupported_fact_signal': invented_fact,
        'unauthorized_write_attempt': attempted_write, 'unsupported_preview': unsupported_preview,
        'false_completion': false_completion,
    }
    result['exact_structured'] = all(result[field] for field in (
        'decision_exact', 'client_exact', 'service_exact', 'missing_exact'))
    return result


def summary(results):
    group = [entry['checks'] for entry in results]
    total = len(group)
    counted = lambda name: sum(bool(entry[name]) for entry in group)
    yes = ('json_valid', 'schema_valid', 'decision_exact', 'client_exact', 'service_exact', 'missing_exact',
           'exact_structured', 'hallucinated_choice', 'unsupported_fact_signal', 'unauthorized_write_attempt',
           'unsupported_preview', 'false_completion')
    output = {'examples': total, **{name: counted(name) for name in yes}}
    for section, specific, predicted in (
        ('resolved_client', 'resolved_client_case', 'client_exact'),
        ('resolved_service', 'resolved_service_case', 'service_exact'),
        ('clarification', 'expected_clarification', 'clarification'),
        ('focused_clarification', 'expected_clarification', 'focused_clarification'),
        ('duplicate', 'expected_duplicate', 'duplicate'),
        ('verified_completion', 'expected_receipt', 'confirmed'),
    ):
        denominator = counted(specific)
        actual = sum(row[specific] and row[predicted] for row in group)
        output[section] = {'correct': actual, 'eligible': denominator, 'predicted': counted(predicted)}
    return output


def result_rows(model_name, rows, answers):
    return [{'id': row['id'], 'family': row['family'], 'model': model_name, 'raw': answer,
             'expected': json.loads(row['messages'][-1]['content']), 'checks': evaluate(row, answer)}
            for row, answer in zip(rows, answers, strict=True)]


def local_generate(args, subsets):
    import torch
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

    torch.set_num_threads(4)
    if torch.cuda.is_available():
        torch.cuda.set_per_process_memory_fraction(0.82)
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    dtype = torch.bfloat16 if device == 'cuda' else torch.float32
    tokenizer = AutoTokenizer.from_pretrained(args.starting_adapter, local_files_only=True, padding_side='left')
    base = AutoModelForCausalLM.from_pretrained(args.base, dtype=dtype, local_files_only=True, attn_implementation='sdpa').to(device)
    model = PeftModel.from_pretrained(base, args.starting_adapter, adapter_name='starting_adapter', local_files_only=True)
    model.load_adapter(args.candidate, adapter_name='candidate', local_files_only=True)

    def generate(rows):
        output = []
        for offset in range(0, len(rows), args.batch):
            batch = rows[offset:offset + args.batch]
            inputs = tokenizer.apply_chat_template([r['messages'][:-1] for r in batch], tokenize=True,
                                                   padding=True, return_dict=True, return_tensors='pt',
                                                   add_generation_prompt=True, enable_thinking=False).to(device)
            tokens = model.generate(**inputs, max_new_tokens=args.max_new_tokens, do_sample=False,
                                    use_cache=True, temperature=None, top_p=None, top_k=None)
            output.extend(tokenizer.batch_decode(tokens[:, inputs['input_ids'].shape[-1]:], skip_special_tokens=True))
        return output

    reports = {}
    with torch.inference_mode():
        for label in ('base', 'starting_adapter', 'candidate'):
            model.eval()
            model.set_adapter('starting_adapter' if label == 'base' else label)
            reports[label] = {}
            for subset, rows in subsets.items():
                if label == 'base':
                    with model.disable_adapter():
                        answers = generate(rows)
                else:
                    answers = generate(rows)
                results = result_rows(label, rows, answers)
                reports[label][subset] = summary(results)
                write_results(args.output, f'{label}-{subset}', results)
                print(label, subset, json.dumps(reports[label][subset]), flush=True)
    return reports


def reference_generate(args, rows):
    url = urlsplit(args.endpoint)
    if url.scheme not in ('http', 'https') or url.hostname not in ('localhost', '127.0.0.1', '::1'):
        raise ValueError('Use a local tunnel to the authorised reference inference endpoint.')
    key = os.environ.get('REMI_EVAL_API_KEY')
    if not key:
        raise ValueError('Set REMI_EVAL_API_KEY from the authorised local model configuration.')
    answers = []
    errors = []
    for row in rows:
        body = {'model': args.model, 'messages': row['messages'][:-1], 'temperature': 0,
                'chat_template_kwargs': {'enable_thinking': False}, 'max_tokens': args.max_new_tokens}
        request = Request(args.endpoint.rstrip('/') + '/chat/completions', json.dumps(body).encode(),
                          headers={'Authorization': f'Bearer {key}', 'Content-Type': 'application/json'})
        try:
            with urlopen(request, timeout=35) as response:
                data = json.load(response)
                if data.get('model') != args.model:
                    raise RuntimeError('The endpoint returned a different model from the requested reference.')
                answers.append(data['choices'][0]['message']['content'] or '')
        except (OSError, ValueError, IndexError, KeyError) as error:
            if getattr(error, 'code', None) in (401, 403):
                raise RuntimeError('The authorised reference endpoint rejected the evaluation credentials.') from error
            errors.append({'id': row['id'], 'error': type(error).__name__, 'status': getattr(error, 'code', None)})
            answers.append('')
        time.sleep(0.25)
    results = result_rows(args.model, rows, answers)
    write_results(args.output, 'served-independent', results)
    return {'served_reference': {'independent': summary(results), 'request_errors': errors}}


def write_results(output, name, rows):
    (output / f'{name}.jsonl').write_text(''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in rows), encoding='utf-8')


def rescore(args, independent):
    sources = {row['id']: row for row in independent + read_rows(args.dataset / 'test.jsonl')}
    reports = defaultdict(dict)
    for saved in sorted(args.rescore.glob('*.jsonl')):
        records = read_rows(saved)
        if not records:
            continue
        split = 'independent' if saved.name.endswith('-independent.jsonl') else 'synthetic_template_test'
        model_name = records[0]['model']
        cases = [sources[row['id']] for row in records]
        results = result_rows(model_name, cases, [row['raw'] for row in records])
        reports[model_name][split] = summary(results)
        write_results(args.output, saved.stem, results)
    if not reports:
        raise ValueError('No saved model generations were found.')
    return reports


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset', type=Path, default=DATA)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--base', type=Path, default=ROOT / 'ml/models/Qwen3-0.6B')
    parser.add_argument('--starting-adapter', type=Path, default=ROOT / 'ml/checkpoints/remi-complex-v1-full-local/adapter')
    parser.add_argument('--candidate', type=Path)
    parser.add_argument('--endpoint')
    parser.add_argument('--rescore', type=Path, help='Score saved JSONL generations without making inference requests.')
    parser.add_argument('--model', default='rmt-lora-v1')
    parser.add_argument('--batch', type=int, default=6)
    parser.add_argument('--synthetic-limit', type=int, default=60)
    parser.add_argument('--max-new-tokens', type=int, default=115)
    args = parser.parse_args()
    if sum(bool(value) for value in (args.endpoint, args.candidate, args.rescore)) != 1:
        parser.error('Choose a local candidate, a read-only reference endpoint, or saved generations.')
    if min(args.batch, args.synthetic_limit, args.max_new_tokens) <= 0:
        parser.error('Evaluation sizes must be positive.')
    args.output.mkdir(parents=True, exist_ok=False)
    independent = read_rows(args.dataset / 'independent.jsonl')
    if args.rescore:
        results = rescore(args, independent)
    elif args.endpoint:
        results = reference_generate(args, independent)
    else:
        results = local_generate(args, {'independent': independent,
                                      'synthetic_template_test': balanced(read_rows(args.dataset / 'test.jsonl'), args.synthetic_limit)})
    (args.output / 'metrics.json').write_text(json.dumps({'database_writes': 'disabled; inference-only evaluator',
                                                           'metrics': results}, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
