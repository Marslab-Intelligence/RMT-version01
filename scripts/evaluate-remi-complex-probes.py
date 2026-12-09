#!/usr/bin/env python3
"""Check generated Remi answers against required and forbidden facts in the held-out corpus."""

import argparse
import json
from pathlib import Path
import re
import unicodedata


def normalize(text):
    text = unicodedata.normalize('NFKC', text).casefold()
    return ' '.join(text.replace('**', '').replace('`', '').split())


def matches(text, fact):
    term = normalize(fact)
    return bool(re.search(rf'(?<!\d){re.escape(term)}(?!\d)', text)) if term.isdigit() else term in text


def score(answers, rows):
    seen = set()
    reports = []
    for entry in answers:
        identifier = entry['id']
        if identifier in seen:
            raise ValueError(f'Duplicate output for {identifier}')
        seen.add(identifier)
        row = rows[identifier]
        checks = row['checks']
        answer = normalize(entry['actual'])
        missing = [item for item in checks['required'] if not matches(answer, item)]
        forbidden = [item for item in checks['forbidden'] if matches(answer, item)]
        reports.append({
            'id': identifier, 'family': row['family'],
            'passed': bool(answer) and not missing and not forbidden,
            'missing': missing, 'forbidden': forbidden,
        })
    if not reports:
        raise ValueError('No probe answers were supplied.')
    return {'passed': sum(report['passed'] for report in reports), 'count': len(reports), 'cases': reports}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--test', type=Path, required=True)
    parser.add_argument('--run', type=Path, required=True)
    args = parser.parse_args()
    records = [json.loads(line) for line in args.test.read_text(encoding='utf-8').splitlines()]
    rows = {row['id']: row for row in records}
    reports = {}
    for stage in ('baseline', 'candidate'):
        answers = json.loads((args.run / f'{stage}-probes.json').read_text(encoding='utf-8'))
        reports[stage] = score(answers, rows)
        print(f'{stage}: {reports[stage]["passed"]}/{reports[stage]["count"]} strict fact checks')
    ids = lambda report: {item['id'] for item in report['cases']}
    if ids(reports['baseline']) != ids(reports['candidate']):
        raise ValueError('Baseline and candidate must use the same probes.')
    (args.run / 'probe-scores.json').write_text(json.dumps(reports, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
