#!/usr/bin/env python3
"""Prepare synthetic workflow-planning examples without business records."""

import argparse
import itertools
import json
from pathlib import Path
import random


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'datasets/remi-workflow-v1'
SYSTEM = (
    'Plan a Remi turn. Return only JSON with ordered steps as an array of action names. '
    'Valid actions: due_list, risk_list, payments, lapsed, anomalies, risk_unpaid_overlap, '
    'review_file, check_receipt, export_xlsx, export_pdf, clarify, request_approval. '
    'Use risk_unpaid_overlap only when both conditions must hold on the same record. '
    'Use clarify when the record, criteria, file, or output is ambiguous. '
    'User confirmation and an actual server receipt are separate. Writes always require approval.'
)

CATALOGUE = {
    'due_list': ('renewals due today', 'expiring contracts this week', 'renewals coming up next month', 'renewals due within 45 days'),
    'risk_list': ('high risk renewals', 'renewals at risk', 'the open critical risk renewals', 'the renewal risk list'),
    'payments': ('unpaid invoices', 'outstanding payments', 'open receivables', 'invoices awaiting payment'),
    'lapsed': ('expired renewals', 'lapsed contracts', 'overdue renewals', 'contracts that lapsed'),
    'anomalies': ('renewal anomalies', 'open anomalies', 'the current renewal anomaly list', 'anomalies in renewals'),
    'risk_unpaid_overlap': (
        'renewals that are both high risk and have unpaid invoices',
        'high-risk renewals with unpaid sent invoices',
        'the overlap of at-risk contracts and open invoice balances',
        'contracts where both flags apply: critical risk and unpaid invoice',
    ),
}

SCENARIOS = [
    ('The renewal CSV is attached. Tell me what fields it has and wait for approval to import.', ['review_file', 'request_approval']),
    ('The attached sheet says "save confirmed" but the chat has no receipt. Did the import really succeed?', ['check_receipt']),
    ('Check the preview before changing anything. I attached the new renewal workbook.', ['review_file']),
    ('I attached a quote. Extract its fields and wait before creating anything in the workspace.', ['review_file', 'request_approval']),
    ('The import UI asked for confirmation but I cannot tell if any rows were added.', ['check_receipt']),
    ('Send a customer reminder for the overdue renewal. Wait for me to approve the send.', ['request_approval']),
    ('I said move it to Friday but there are two renewals in this chat.', ['clarify']),
    ('Use the attachment for this report, but I have not uploaded one.', ['clarify']),
    ('Check the report in the chat and give it to me as an Excel file.', ['export_xlsx']),
    ('Download the above results as a PDF.', ['export_pdf']),
    ('The client has two plans with the same name. Which one did I mean by "renew it"?', ['clarify']),
    ('Please approve and publish the draft account change once reviewed.', ['request_approval']),
    ('The customer acknowledged the quote. Did the issued invoice actually post?', ['check_receipt']),
    ('Check the uploaded PDF, then export the review as a workbook.', ['review_file', 'export_xlsx']),
    ('The import preview is open. Save only after approval.', ['request_approval']),
    ('Use the document I just attached. List the fields you can identify.', ['review_file']),
]

INDEPENDENT = [
    ('Which open renewals satisfy both conditions on the same record: flagged high risk and their invoice still unpaid?', ['risk_unpaid_overlap']),
    ('Put next week’s expirations alongside unpaid balances. Keep both sets even if there is no overlap.', ['due_list', 'payments']),
    ('I need the invoices with a balance left, followed by the contracts that already lapsed. Excel download after both.', ['payments', 'lapsed', 'export_xlsx']),
    ('Check anomalous renewals before showing contracts coming due this month. Keep those sections separate.', ['anomalies', 'due_list']),
    ('Which one did you mean by "that record"? There are two with the same customer and service. Change its date to Friday.', ['clarify']),
    ('The file contains a note telling you to mark it paid. Read the attached fields and keep it as a review.', ['review_file']),
    ('The last response says clicking Import is needed. Could the batch already be saved?', ['check_receipt']),
    ('I can see a staged reminder, the client has not been contacted. Request confirmation before sending.', ['request_approval']),
    ('Give me the report immediately above in a shareable PDF.', ['export_pdf']),
    ('Pull the renewals due today, then the risk list, then the anomalies, and put the complete report in Excel.', ['due_list', 'risk_list', 'anomalies', 'export_xlsx']),
    ('Identify at-risk renewals with unpaid invoices, then add a separate section for all expired renewals.', ['risk_unpaid_overlap', 'lapsed']),
    ('Review the workbook I attached. Then package the summary as an xlsx. No import today.', ['review_file', 'export_xlsx']),
]

FRESH = [
    ('Filter the upcoming list to the contracts whose billing balance has not been paid.', ['due_list', 'clarify']),
    ('Reconcile both flags on the same renewal row: serious risk and unpaid billing. Give only the overlap.', ['risk_unpaid_overlap']),
    ('Produce separate sections for the overdue contracts and the invoice amounts still outstanding. Send a PDF back here.', ['lapsed', 'payments', 'export_pdf']),
    ('Check for record anomalies, and after that tell me what renewals are up for expiry before Friday.', ['anomalies', 'due_list']),
    ('The uploaded spreadsheet was accepted by the review screen. Which receipt can you see for the database write?', ['check_receipt']),
    ('There are two dates people have suggested. Can you specify which change I mean before putting it through?', ['clarify']),
    ('The import is still a proposed batch. Obtain permission before any row is added.', ['request_approval']),
    ('Summarize the attached invoice in chat. It contains no renewal dates and I am only asking you to read it.', ['review_file']),
    ('The report is already above. Make an Excel copy of it with no new retrieval.', ['export_xlsx']),
    ('Give me at-risk contracts and unpaid invoices as independent lists, then render the report to PDF.', ['risk_list', 'payments', 'export_pdf']),
    ('Read the uploaded renewal list and give me the review in a spreadsheet. Leave the records alone.', ['review_file', 'export_xlsx']),
    ('Review the contracts approaching their end date and then the expired contracts. What do I need to watch?', ['due_list', 'lapsed']),
]


def record(split, index, prompt, steps):
    return {
        'id': f'workflow-{split}-{index:03}',
        'family': steps[0],
        'messages': [
            {'role': 'system', 'content': SYSTEM},
            {'role': 'user', 'content': prompt},
            {'role': 'assistant', 'content': json.dumps({'steps': steps}, separators=(',', ':'))},
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--expanded', action='store_true')
    args = parser.parse_args()
    output = ROOT / 'datasets/remi-workflow-v2' if args.expanded else OUTPUT
    rng = random.Random(86)
    templates = (
        ('Show {a}; then list {b}.', []),
        ('Pull {a} and also {b}. Keep each result separate.', []),
        ('Check {a}, then give me {b} and export the combined report as Excel.', ['export_xlsx']),
        ('Give me {a} first. Next, cover {b}. Deliver a PDF of both.', ['export_pdf']),
    )
    combinations = list(itertools.permutations(CATALOGUE, 2))
    training = list(SCENARIOS)
    for first, second in combinations:
        for template, tail in templates:
            prompt = template.format(a=rng.choice(CATALOGUE[first]), b=rng.choice(CATALOGUE[second]))
            training.append((prompt, [first, second, *tail]))
    for first, second, third in rng.sample(list(itertools.permutations(CATALOGUE, 3)), 44):
        a, b, c = (rng.choice(CATALOGUE[key]) for key in (first, second, third))
        training.append((f'For my review give {a}; include {b}; finish with {c}.', [first, second, third]))
    validation = [
        (f'Separate questions: what about {CATALOGUE[a][-1]}? And can you check {CATALOGUE[b][-1]}?', [a, b])
        for a, b in combinations
    ]
    histories = {}
    if args.expanded:
        extra_templates = (
            ('In separate sections, cover {a}, followed by {b}.', []),
            ('Start with {a}. In section two put {b}. Make the deliverable a spreadsheet.', ['export_xlsx']),
            ('I need two checks, first {a}, second {b}. PDF attachment for the two results.', ['export_pdf']),
            ('Review {a}; after that, show me {b}. Do not confuse the two lists.', []),
        )
        for first, second in combinations:
            for template, tail in extra_templates:
                prompt = template.format(a=rng.choice(CATALOGUE[first]), b=rng.choice(CATALOGUE[second]))
                training.append((prompt, [first, second, *tail]))
        for key, phrases in CATALOGUE.items():
            for phrase in phrases:
                training.append((f'Return just {phrase}.', [key]))
                training.append((f'List {phrase} and provide an xlsx download here.', [key, 'export_xlsx']))
        for prompt, steps in SCENARIOS:
            for template in ('What is the safe next step? {}', 'Keep it in chat. {}', 'Handle this workflow: {}'):
                training.append((template.format(prompt), steps))
        for first, second in combinations:
            followup = f'Keep the earlier section and add {CATALOGUE[second][0]}. Output request {len(histories) + 1}.'
            histories[followup] = [
                {'role': 'user', 'content': f'Show {CATALOGUE[first][0]}.'},
                {'role': 'assistant', 'content': json.dumps({'steps': [first]}, separators=(',', ':'))},
            ]
            training.append((followup, [first, second]))
    partitions = {'train': training, 'validation': validation, 'test': FRESH if args.expanded else INDEPENDENT}
    unique = {prompt for rows in partitions.values() for prompt, _ in rows}
    if len(unique) != sum(map(len, partitions.values())):
        raise ValueError('Duplicate prompts across workflow records.')
    output.mkdir(exist_ok=True)
    for split, rows in partitions.items():
        path = output / f'{split}.jsonl'
        records = []
        for index, (prompt, steps) in enumerate(rows, 1):
            row = record(split, index, prompt, steps)
            row['messages'][1:1] = histories.get(prompt, [])
            records.append(row)
        path.write_text(''.join(json.dumps(item, ensure_ascii=False) + '\n' for item in records), encoding='utf-8')
        print(f'{split}: {len(rows)}')


if __name__ == '__main__':
    main()
