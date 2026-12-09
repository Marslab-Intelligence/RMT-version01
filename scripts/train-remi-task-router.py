#!/usr/bin/env python3
"""Fit and evaluate a lightweight Remi task-domain router without invoking any tools."""

import argparse
from collections import Counter, defaultdict
import hashlib
import json
from math import log
from pathlib import Path
import re

FAMILIES = {
    'renewals': 'renewal_window corrected_window risk_order renewal_cycle latest_revision constrained_queue date-filter risk-count calendar-next remaining-exposure license-gap',
    'finance': 'confirmed_receipts credit_balance invoice_scope tax_quote invoice_match payment_status payment-balance status-evidence',
    'execution': 'approval_matrix failed_delivery exact_export ambiguous_reference partial_execution future_schedule dispatch-evidence',
    'application': 'recovery_reminders finance_sync bulk_import communications_check quotation_preview safe_report',
    'coordination': 'ownership_handoff rescope_summary after_review budget_dependencies next_business_day latest_evidence scope-check correction everyday',
}
GROUP_BY_FAMILY = {family: group for group, families in FAMILIES.items() for family in families.split()}

# Independent review labels for the 24 authored transfer cases in remi-complex-v1.
AUTHORED = {
    'test-00024': 'execution', 'test-00037': 'execution', 'test-00038': 'finance', 'test-00078': 'renewals',
    'test-00092': 'coordination', 'test-00116': 'coordination', 'test-00134': 'execution', 'test-00179': 'renewals',
    'test-00188': 'finance', 'test-00215': 'finance', 'test-00224': 'renewals', 'test-00247': 'execution',
    'test-00250': 'application', 'test-00269': 'finance', 'test-00284': 'coordination', 'test-00316': 'coordination',
    'test-00320': 'execution', 'test-00341': 'coordination', 'test-00424': 'application', 'test-00425': 'renewals',
    'test-00432': 'renewals', 'test-00437': 'coordination', 'test-00459': 'finance', 'test-00465': 'coordination',
}

def read_split(path):
    with path.open(encoding='utf-8') as source:
        return [json.loads(line) for line in source]


def label(row):
    family = row['family']
    if family == 'independent_challenge':
        return AUTHORED[row['id']]
    if family == 'verified-registry':
        tool_names = [call['function']['name'] for message in row['messages'] for call in message.get('tool_calls', ())]
        return 'finance' if any('invoice' in name for name in tool_names) else 'renewals'
    if family in GROUP_BY_FAMILY:
        return GROUP_BY_FAMILY[family]
    if row['source'].startswith('remi-rmt-v1:'):
        # Replay workflow questions use the application's manual (except knowledge-retention families above).
        return 'application'
    raise ValueError(f'Unlabelled family {family!r}')


def features(text):
    text = re.sub(r'\b[TVH]\d{2}-\d{3}(?:-[A-H])?\b', ' record ', text, flags=re.I)
    text = re.sub(r'\b\d+(?:[.,:/-]\d+)*\b', ' number ', text)
    words = re.findall(r"[^\W_]+(?:['’][^\W_]+)*", text.casefold(), re.UNICODE)
    return set(words) | {f'{left}/{right}' for left, right in zip(words, words[1:])}


def row_text(row):
    # Use only the information available to a router before an answer or tool result.
    return '\n'.join(message['content'] for message in row['messages'] if message['role'] == 'user')


def train(rows):
    docs = Counter()
    vocabulary = Counter()
    counts = defaultdict(Counter)
    for row in rows:
        group = label(row)
        terms = features(row_text(row))
        docs[group] += 1
        vocabulary.update(terms)
        counts[group].update(terms)
    terms = sorted(word for word, count in vocabulary.items() if count >= 4)
    models = {}
    for group in docs:
        occurrences = counts[group]
        total = sum(occurrences[term] for term in terms)
        denominator = total + len(terms)
        models[group] = {
            'default': -log(denominator),
            'weights': {term: log(1 + occurrences[term]) - log(denominator)
                        for term in terms if occurrences[term]},
        }
    return {'version': 1, 'examples': len(rows), 'counts': dict(docs), 'vocabulary': terms, 'models': models}


def predictor(model):
    vocabulary = set(model['vocabulary'])

    def predict(text):
        terms = features(text) & vocabulary
        if not terms:
            return None
        return max(model['models'], key=lambda name: sum(
            model['models'][name]['weights'].get(term, model['models'][name]['default']) for term in terms
        ))

    return predict


def evaluate(rows, predict):
    confusion = defaultdict(Counter)
    authored = []
    for row in rows:
        expected, actual = label(row), predict(row_text(row))
        confusion[expected][actual or 'unrouted'] += 1
        if row['family'] == 'independent_challenge':
            authored.append({'id': row['id'], 'expected': expected, 'predicted': actual})
    return {
        'examples': len(rows),
        'correct': sum(counts[origin] for origin, counts in confusion.items()),
        'confusion': {name: dict(counts) for name, counts in confusion.items()},
        'authored': authored,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    data = {split: read_split(args.dataset / f'{split}.jsonl') for split in ('train', 'validation', 'test')}
    model = train(data['train'])
    predict = predictor(model)
    results = {
        'train_examples': model['examples'],
        'dataset_sha256': {split: hashlib.sha256((args.dataset / f'{split}.jsonl').read_bytes()).hexdigest() for split in data},
        'labels': model['counts'],
        'validation': evaluate(data['validation'], predict),
        'test': evaluate(data['test'], predict),
    }
    (args.output / 'router.json').write_text(json.dumps(model, ensure_ascii=False) + '\n', encoding='utf-8')
    (args.output / 'evaluation.json').write_text(json.dumps(results, indent=2) + '\n', encoding='utf-8')
    independent = results['test']['authored']
    print(f'Training: {results["train_examples"]} rows')
    for split in ('validation', 'test'):
        print(f'{split}: {results[split]["correct"]}/{results[split]["examples"]} correct')
    print(f'Independent authored test: {sum(case["expected"] == case["predicted"] for case in independent)}/{len(independent)} correct')


if __name__ == '__main__':
    main()
