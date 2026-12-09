#!/usr/bin/env python3
"""Audit the supplied Remi SFT splits and produce capped, template-disjoint pilot data."""

import argparse
import hashlib
import json
import random
import re
from collections import Counter, defaultdict
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path


DOCUMENTS = (
    "budget summary|contract draft|customer feedback|deployment checklist|design review|incident report|"
    "inventory report|meeting agenda|onboarding guide|presentation|product roadmap|project proposal|"
    "release plan|research notes|support tickets|team schedule|test results|training material|travel plan|weekly report"
)
SLOTS = re.compile(rf"\b(?:{DOCUMENTS}|alex|casey|jordan|kim|lee|morgan|priya|ravi|sam|taylor|"
                   r"monday|tuesday|wednesday|thursday|friday|formal|casual|detailed|brief|plain english)\b|\d+", re.I)
TIMING = re.compile(r"\b(?:before|during|by|on|for) (?:our next meeting|tomorrow.s review|"
                    r"this week|next week|the deadline|today|the team meeting)\b", re.I)
CORRECTION = 'That seems wrong. Check again.'
NUM = re.compile(r"\b\d+(?:\.\d+)?\b")
SENSITIVE = re.compile(r'[\w.+-]+@[\w.-]+\.[a-z]{2,}|\bhttps?://|\b\d{8,}\b|'
                       r'\b(?:bearer\s+[a-z0-9._-]+|(?:api[_ -]?key|password|secret)\s*[:=])|'
                       r'-----BEGIN [A-Z ]*PRIVATE KEY-----', re.I)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def read_split(path):
    result = {}
    with path.open(encoding='utf-8') as stream:
        for line_number, line in enumerate(stream, 1):
            row = json.loads(line)
            messages = row['messages']
            roles = [message['role'] for message in messages]
            expected = ['system'] + ['user', 'assistant'] * ((len(messages) - 1) // 2)
            if (set(row) != {'messages'} or roles != expected or len(roles) not in (3, 5)
                    or any(set(m) != {'role', 'content'} or not isinstance(m['content'], str)
                           or not m['content'].strip() or '<|' in m['content'] for m in messages)):
                raise ValueError(f'{path}:{line_number}: invalid conversation or reserved chat token')
            key = hashlib.sha256(canonical(row).encode()).hexdigest()
            if key in result:
                raise ValueError(f'{path}:{line_number}: exact duplicate')
            result[key] = row
    return result


def family(row):
    first_user = row['messages'][1]['content'].lower()
    return SLOTS.sub('#', TIMING.sub('#', first_user))


def check(row):
    messages = row['messages']
    question, answer = messages[1]['content'], messages[-1]['content']
    prompt_numbers = [int(number) for number in NUM.findall(question)]
    answer_numbers = [Decimal(number) for number in NUM.findall(answer)]
    masked = []
    if len(messages) == 5 and messages[3]['content'] == CORRECTION:
        match = re.fullmatch(r'Add (\d+) and (\d+)\.', question)
        if not match:
            return 'unrecognized correction', masked
        first, second = map(int, match.groups())
        corrected = re.search(r'=\s*(\d+)\b', answer)
        incorrect = re.fullmatch(r'(\d+)\.', messages[2]['content'])
        if not corrected or int(corrected[1]) != first + second or not incorrect or int(incorrect[1]) == first + second:
            return 'malformed correction', masked
        return None, [2]

    if len(messages) == 5 and messages[3]['content'] == 'When is that review?':
        day = re.search(r'use (\w+) as the review day, not (\w+)', question, re.I)
        if not day or day[1].lower() == day[2].lower():
            return 'contradictory weekday', masked
        if not re.search(rf'\bon {day[1]}\b', answer, re.I):
            return 'incorrect weekday', masked
        if re.search(r'\breview review\b', answer, re.I):
            return 'duplicated wording', masked

    if re.search(r'\ba (?:incident|inventory|onboarding)\b|\ba (?:support tickets|test results|training material)\b|'
                 r'\b(?:support tickets|test results) (?:has|is|says)\b', question + ' ' + answer, re.I):
        return 'template grammar error', masked
    if question.startswith('We are preparing ') and 'Keep it detailed' in question:
        return 'generic reply ignores requested detail', masked
    if question.startswith('How do I sample ') and prompt_numbers and prompt_numbers[0] == 1:
        return 'template grammar error', masked

    expected = None
    if question.startswith('For a batch of '):
        count, capacity = prompt_numbers
        expected = [(count + capacity - 1) // capacity]
    elif re.match(r'\d+ tasks are planned', question):
        count, teams, per_team = prompt_numbers
        remaining = count - teams * per_team
        if remaining < 0 and answer_numbers[:2] == [count, -remaining] and answer.startswith('All '):
            # The prompt describes work already completed while the answer treats it as capacity.
            return 'ambiguous completion premise', masked
        expected = [max(remaining, 0)]
    elif question.startswith('If ') and 'person-hours' in answer:
        people, hours = prompt_numbers
        expected = [people * hours]
    elif question.startswith('Compare costs of '):
        first, second = prompt_numbers
        if first != second and not answer.startswith('The first option' if first < second else 'The second option'):
            return 'cost ranking mismatch', masked
        if first != second:
            expected = [abs(first - second)]
    elif question.startswith('We have ') and 'leftover items' in question:
        expected = list(divmod(*prompt_numbers))
    elif question.startswith('We finished '):
        done, total = prompt_numbers
        expected = [round(Decimal(done * 100) / total, 2)]
    elif question.startswith('Our ') and 'are overdue' in question:
        total, overdue = prompt_numbers
        expected = [overdue, total, round(Decimal(overdue * 100) / total, 1)]
    if expected is not None and answer_numbers[:len(expected)] != expected:
        return 'arithmetic mismatch', masked
    return None, masked


def write_rows(path, rows):
    with path.open('x', encoding='utf-8') as stream:
        for row in rows:
            stream.write(canonical(row) + '\n')


def prepare_remediation(source, output, examples):
    """Mix verified synthetic examples and replay examples for a bounded pilot."""
    pack = json.loads(examples.read_text(encoding='utf-8'))
    splits = {}
    counts = {}
    prompts = set()
    for offset, split in enumerate(('train', 'validation')):
        replay_path = source / f'{split}.jsonl'
        replay = [json.loads(line) for line in replay_path.read_text(encoding='utf-8').splitlines()]
        system = 'You are Remi, the renewal assistant in RMT. Be concise, friendly, and use only information available to you.'
        rows = []

        def add(*turns, masked=()):
            prompt = ' '.join(turn.casefold().strip() for turn in turns[::2])
            if prompt in prompts or any(not turn.strip() or '<|' in turn for turn in turns):
                raise ValueError('Duplicate or invalid remediation record')
            prompts.add(prompt)
            rows.append({'messages': [{'role': 'system', 'content': system}] + [
                {'role': 'user' if index % 2 == 0 else 'assistant', 'content': turn}
                for index, turn in enumerate(turns)], 'masked_assistant_indices': list(masked)})

        for category in ('tone', 'grounding', 'multilingual'):
            for question, answer in pack[split][category]:
                add(question, answer)
        for turns in pack[split].get('grounding_corrections', []):
            if len(turns) != 4 or turns[1].casefold() == turns[3].casefold():
                raise ValueError('Grounding corrections require an incorrect turn and a distinct correction')
            add(*turns, masked=(2,))
        for example in pack[split].get('snapshot_filters', []):
            as_of = date.fromisoformat(example['as_of'])
            if example['offset'] not in (0, 1):
                raise ValueError('Snapshot examples must ask for today or tomorrow')
            target = as_of + timedelta(days=example['offset'])
            entries = [(label, date.fromisoformat(day)) for label, day in example['records']]
            if len({label for label, _ in entries}) != len(entries):
                raise ValueError('Snapshot labels must be unique')
            feed = ', '.join(f'{label} ({day:%d %B %Y})' for label, day in entries)
            matches = [label for label, day in entries if day == target]
            response = ', '.join(matches) + '.' if matches else 'The supplied list has no entries for that date.'
            add(f"{example['question']}\nWorkspace date {as_of:%d %B %Y}. Schedule: {feed}.", response)
        for turns in pack[split].get('precise_corrections', []):
            if len(turns) != 4 or turns[1].casefold() == turns[3].casefold():
                raise ValueError('Comparison corrections require an incorrect turn and a distinct correction')
            add(*turns, masked=(2,))
        for day, shift, name, event in pack[split]['dates']:
            old = date.fromisoformat(day)
            new = old + timedelta(days=shift)
            old_text, new_text = (f'{item.day} {item:%B %Y}' for item in (old, new))
            direction = 'later' if shift > 0 else 'earlier'
            add(f'The {event} with {name} is on {old_text}.', 'I have that date for the current conversation.',
                f'They moved it {abs(shift)} calendar days {direction}. What date should I record?', f'{new_text}.')
        for quantity, price, adjustment, rate, unit in pack[split]['prices']:
            subtotal = quantity * price
            net = subtotal + adjustment
            total = Decimal(net) * (Decimal(1) + Decimal(rate) / 100)
            operation = 'discount' if adjustment < 0 else 'fee'
            sign = '−' if adjustment < 0 else '+'
            add(f'We are billing {quantity} {unit} at ₹{price:,} each. Apply a ₹{abs(adjustment):,} {operation} before {rate}% tax. What is the final total?',
                f'The total is ₹{total:,.2f}. {quantity} × ₹{price:,} = ₹{subtotal:,}; ₹{subtotal:,} {sign} ₹{abs(adjustment):,} = ₹{net:,} before {rate}% tax.')
        for left, right, first, second, unit in pack[split]['corrections']:
            if first == second:
                raise ValueError('Correction cases need unequal values')
            larger, smaller = (left, right) if first > second else (right, left)
            add(f'The {left} lists {first} {unit} and the {right} lists {second} {unit}.',
                f'The {smaller} lists {abs(first - second)} more {unit} than the {larger}.',
                'That comparison is backwards. Correct it in one sentence.',
                f'The {larger} lists {abs(first - second)} more {unit} than the {smaller}.', masked=(2,))
        counts[split] = {'remediation': len(rows), 'replay': 18 if split == 'train' else 6}
        shuffle = random.Random(42 + offset)
        rows.extend(shuffle.sample(replay, counts[split]['replay']))
        shuffle.shuffle(rows)
        splits[split] = rows

    output.mkdir(parents=True, exist_ok=False, mode=0o700)
    for name, rows in splits.items():
        write_rows(output / f'{name}.jsonl', rows)
    report = {'counts': counts, 'synthetic_source_sha256': digest(examples),
              'dataset_sha256': {name: digest(output / f'{name}.jsonl') for name in splits}}
    (output / 'audit.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2))


def mix_grounding_and_tools(source, output, examples, tool_source):
    pack = json.loads(examples.read_text(encoding='utf-8'))
    splits, counts, hashes = {}, {}, {}
    seen = set()
    for offset, split in enumerate(('train', 'validation')):
        text = source / f'{split}.jsonl'
        tools = tool_source / f'{split}.jsonl'
        hashes[split] = {'grounding': digest(text), 'tools': digest(tools)}
        rows = [json.loads(line) for line in text.read_text(encoding='utf-8').splitlines()]
        tool_rows = [row for line in tools.read_text(encoding='utf-8').splitlines()
                     if (row := json.loads(line)).get('tools')]
        labels = {example[0] for category in ('grounding', 'grounding_corrections') for example in pack[split][category]}
        grounding = [row for row in rows if row['messages'][1]['content'] in labels]
        remaining = [row for row in rows if row['messages'][1]['content'] not in labels]
        if len(grounding) != len(labels) or not tool_rows:
            raise ValueError('Missing grounding rows or verified tool captures')
        rng = random.Random(42 + offset)
        replay = rng.sample(remaining, min(22 if split == 'train' else 8, len(remaining)))
        combined = grounding + replay + tool_rows
        rng.shuffle(combined)
        for row in combined:
            prompt = row['messages'][1]['content'].casefold().strip()
            if prompt in seen:
                raise ValueError('Duplicate prompt in mixed pilot splits')
            seen.add(prompt)
        splits[split] = combined
        counts[split] = {'grounding': len(grounding), 'replay': len(replay), 'tool_captures': len(tool_rows)}

    output.mkdir(parents=True, exist_ok=False, mode=0o700)
    for split, rows in splits.items():
        write_rows(output / f'{split}.jsonl', rows)
    report = {'counts': counts, 'source_sha256': hashes,
              'dataset_sha256': {name: digest(output / f'{name}.jsonl') for name in splits}}
    (output / 'audit.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2))


def read_reviewed_corrections(path, system_message, known_families):
    """Import only corrections supplied with separate consent and reviewer attestations."""
    fields = {'correction_id', 'consent_reference', 'evidence_reference', 'submitted_by', 'reviewed_by',
              'approved_for_training', 'de_identified', 'user', 'corrected_answer'}
    text_fields = fields - {'approved_for_training', 'de_identified'}
    approved, ids, prompts = [], set(), set(known_families)
    with path.open(encoding='utf-8') as stream:
        for index, line in enumerate(stream, 1):
            row = json.loads(line)
            if (set(row) != fields or any(not isinstance(row[key], str) or not row[key].strip() for key in text_fields)
                    or row['approved_for_training'] is not True or row['de_identified'] is not True
                    or row['submitted_by'].strip().casefold() == row['reviewed_by'].strip().casefold()):
                raise ValueError(f'{path}:{index}: missing consent, evidence, de-identification or independent review')
            examples = [row['user'].strip(), row['corrected_answer'].strip()]
            if any(len(text) > 1800 or SENSITIVE.search(text) or '<|' in text or '<think>' in text for text in examples):
                raise ValueError(f'{path}:{index}: text failed the correction export checks')
            record = {'messages': [system_message, {'role': 'user', 'content': examples[0]},
                                   {'role': 'assistant', 'content': examples[1]}], 'masked_assistant_indices': []}
            key = family(record)
            if key in prompts or row['correction_id'] in ids:
                raise ValueError(f'{path}:{index}: repeated correction or known template family')
            prompts.add(key)
            ids.add(row['correction_id'])
            approved.append(record)
    if not approved:
        raise ValueError('The reviewed corrections file is empty')
    return approved


def prepare(source, output, max_per_family, reviewed_corrections=None):
    splits = {name: read_split(source / f'remi_{name}.jsonl') for name in ('train', 'validation', 'test')}
    combined = read_split(source / 'remi_all.jsonl')
    union = set().union(*(set(split) for split in splits.values()))
    if len(union) != sum(map(len, splits.values())) or union != set(combined):
        raise ValueError('The three splits overlap or do not match remi_all.jsonl')

    decisions = Counter()
    groups = {name: defaultdict(list) for name in splits}
    rejected = []
    masks = Counter()
    families = {name: {family(row) for row in rows.values()} for name, rows in splits.items()}
    for name, rows in splits.items():
        for key, row in rows.items():
            problem, masked = check(row)
            if problem:
                decisions[problem] += 1
                rejected.append({'split': name, 'sha256': key, 'reason': problem})
                continue
            masks[name] += len(masked)
            groups[name][family(row)].append((key, {'messages': row['messages'], 'masked_assistant_indices': masked}))

    # Hold out whole templates and preserve the source of each record. The supplied test split
    # remains untouched on disk. The pilot's behavioral evaluation uses independent scenarios.
    common = set(groups['train']) & set(groups['validation'])
    val_families = {key for key in common if int(hashlib.sha256(key.encode()).hexdigest(), 16) % 5 == 0}
    val_families -= {key for key in common if key.startswith('add ')}
    if not val_families:
        raise ValueError('No eligible held-out families')
    selected = {}
    for name in ('train', 'validation'):
        kept = []
        for key, rows in sorted(groups[name].items()):
            if (key in val_families) != (name == 'validation'):
                decisions[f'{name} subset excluded by family split'] += len(rows)
                continue
            ordered = sorted(rows)
            cap = max_per_family if name == 'train' else min(max_per_family, 16)
            kept.extend(record for _, record in ordered[:cap])
            decisions[f'{name} template cap'] += max(0, len(rows) - cap)
        selected[name] = sorted(kept, key=lambda row: hashlib.sha256(canonical(row).encode()).hexdigest())

    approved = []
    if reviewed_corrections:
        system_message = next(iter(combined.values()))['messages'][0]
        approved = read_reviewed_corrections(reviewed_corrections, system_message, set().union(*families.values()))
        selected['train'].extend(approved)

    output.mkdir(parents=True, exist_ok=False, mode=0o700)
    write_rows(output / 'rejected.jsonl', rejected)
    for name, rows in selected.items():
        write_rows(output / f'{name}.jsonl', rows)
    report = {
        'source_counts': {name: len(rows) for name, rows in splits.items()},
        'source_hashes': {path.name: digest(path) for path in sorted(source.glob('remi_*.jsonl'))},
        'exact_duplicates_or_overlaps': 0,
        'distinct_final_responses': len({row['messages'][-1]['content'] for row in combined.values()}),
        'template_family_counts': {name: len(values) for name, values in families.items()},
        'train_validation_shared_families': len(families['train'] & families['validation']),
        'train_test_shared_families': len(families['train'] & families['test']),
        'eligible_correction_masks': masks,
        'decisions': decisions,
        'pilot_counts': {name: len(rows) for name, rows in selected.items()},
        'pilot_masked_historical_turns': {name: sum(len(row['masked_assistant_indices']) for row in rows)
                                          for name, rows in selected.items()},
        'pilot_hashes': {name: digest(output / f'{name}.jsonl') for name in selected},
        'reviewed_corrections': {'count': len(approved), 'source_sha256': digest(reviewed_corrections)}
        if reviewed_corrections else None,
    }
    (output / 'audit.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--max-per-family', type=int, default=24)
    parser.add_argument('--reviewed-corrections', type=Path)
    parser.add_argument('--remediation-examples', type=Path)
    parser.add_argument('--mix-tool-captures', type=Path)
    args = parser.parse_args()
    if args.max_per_family < 1:
        parser.error('--max-per-family must be positive')
    if args.mix_tool_captures:
        if not args.remediation_examples or args.reviewed_corrections:
            parser.error('--mix-tool-captures requires the remediation examples and prepared splits')
        mix_grounding_and_tools(args.source, args.output, args.remediation_examples, args.mix_tool_captures)
    elif args.remediation_examples:
        if args.reviewed_corrections:
            parser.error('Prepare the remediation and reviewed-correction revisions separately')
        prepare_remediation(args.source, args.output, args.remediation_examples)
    else:
        prepare(args.source, args.output, args.max_per_family, args.reviewed_corrections)
