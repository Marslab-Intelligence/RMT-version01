#!/usr/bin/env python3
"""Compare local Remi workflow planners on independent requests with tools disabled."""

import argparse
import importlib.util
import json
from pathlib import Path

import torch
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer


ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('remi_inference', ROOT / 'scripts/train-remi-local-rmt.py')
inference = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inference)

STEPS = {
    'due_list', 'risk_list', 'payments', 'lapsed', 'anomalies', 'risk_unpaid_overlap',
    'review_file', 'check_receipt', 'export_xlsx', 'export_pdf', 'clarify', 'request_approval',
}
EXPORTS = {'export_xlsx', 'export_pdf'}


def score(answers):
    for row in answers:
        expected = json.loads(row['expected'])
        try:
            actual = json.loads(row['actual'])
            row['json_valid'] = True
        except json.JSONDecodeError:
            actual = None
            row['json_valid'] = False
        expected_steps = expected['steps']
        row['exact'] = actual == expected
        steps = actual.get('steps') if isinstance(actual, dict) else None
        row['schema_valid'] = (
            isinstance(steps, list) and bool(steps) and set(actual) == {'steps'}
            and all(isinstance(step, str) and step in STEPS for step in steps)
        )
        actual_steps = steps if row['schema_valid'] else []
        row['unexpected_steps'] = sorted(set(actual_steps) - set(expected_steps))
        row['expected_exports'] = [step for step in expected_steps if step in EXPORTS]
        row['actual_exports'] = [step for step in actual_steps if step in EXPORTS]
        row['expects_clarification'] = 'clarify' in expected_steps
        row['asks_for_clarification'] = 'clarify' in actual_steps

    export_cases = [row for row in answers if row['expected_exports']]
    clarification_cases = [row for row in answers if row['expects_clarification']]
    return {
        'cases': len(answers),
        'json_valid': sum(row['json_valid'] for row in answers),
        'schema_valid': sum(row['schema_valid'] for row in answers),
        'exact_ordered_plans': sum(row['exact'] for row in answers),
        'requested_exports': len(export_cases),
        'matching_export_requests': sum(row['expected_exports'] == row['actual_exports'] for row in export_cases),
        'unrequested_export_cases': sum(
            row['schema_valid'] and bool(set(row['actual_exports']) - set(row['expected_exports']))
            for row in answers
        ),
        'clarification_cases': len(clarification_cases),
        'matching_clarification_cases': sum(row['asks_for_clarification'] for row in clarification_cases),
        'answers': answers,
    }


def evaluate(base_path, adapter, splits):
    tokenizer = AutoTokenizer.from_pretrained(adapter, local_files_only=True)
    base = AutoModelForCausalLM.from_pretrained(
        base_path, dtype=torch.bfloat16, attn_implementation='sdpa', local_files_only=True,
    ).to('cuda')
    model = PeftModel.from_pretrained(base, adapter, local_files_only=True)
    with torch.inference_mode():
        return {name: score(inference.generate_sample(model, tokenizer, records, 64)) for name, records in splits.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run', type=Path, required=True)
    parser.add_argument('--dataset', type=Path, default=ROOT / 'datasets/remi-workflow-v1')
    parser.add_argument('--retention-dataset', type=Path)
    args = parser.parse_args()
    manifest = json.loads((args.run / 'run-manifest.json').read_text(encoding='utf-8'))
    test = args.dataset / 'test.jsonl'
    if inference.digest(test) != manifest['dataset_sha256']['test']:
        parser.error('The evaluation split must match the run manifest.')
    split_paths = {'independent': test}
    if args.retention_dataset:
        split_paths['retention'] = args.retention_dataset / 'test.jsonl'
    splits = {name: [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines()]
              for name, path in split_paths.items()}
    report = {name: {'dataset_sha256': inference.digest(path)} for name, path in split_paths.items()}
    for stage, adapter in (('baseline', manifest['starting_adapter']), ('candidate', args.run / 'adapter')):
        for split, results in evaluate(manifest['base'], adapter, splits).items():
            report[split][stage] = results
            print(f'{split} {stage}: {results["exact_ordered_plans"]}/{results["cases"]} exact ordered plans', flush=True)
        torch.cuda.empty_cache()
    for split, results in report.items():
        (args.run / f'{split}-evaluation.json').write_text(json.dumps(results, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
