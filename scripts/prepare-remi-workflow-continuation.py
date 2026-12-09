#!/usr/bin/env python3
"""Build a workflow continuation corpus with contrastive requests and an untouched holdout."""

import hashlib
import importlib.util
import json
from pathlib import Path
import random


ROOT = Path(__file__).resolve().parents[1]
PREVIOUS = ROOT / 'datasets/remi-workflow-v2'
OUTPUT = ROOT / 'datasets/remi-workflow-v3'
spec = importlib.util.spec_from_file_location('workflow', ROOT / 'scripts/prepare-remi-workflow-sft.py')
workflow = importlib.util.module_from_spec(spec)
spec.loader.exec_module(workflow)


DOCUMENTS = (
    'the renewal register attached to this chat',
    'the attached vendor invoice',
    'the quote I just uploaded',
    'the spreadsheet with contracts to review',
    'the attached PDF renewal notice',
    'the attached customer renewal CSV',
    'the Word contract attached above',
    'the workbook that just finished uploading',
)

AMBIGUITIES = (
    'a renewal change with two matching records and no contract number',
    'the only invoice the client paid, when we have two invoices and no payment reference',
    'renewals due in the next period, with no dates or definition of period',
    'a joined list of upcoming renewals and invoice balances without an agreed match key',
    'a request to move it to Monday, when two contracts are pinned in the chat',
    'a file comparison with only one file attached',
    'a request to export one of two shown tables without identifying the table',
    'a report for an account name shared by two unrelated customers',
)

RECEIPTS = (
    'The review shows a confirmation button, but nobody has provided a completed batch receipt.',
    'The import was approved and queued. I still have no committed batch ID.',
    'A draft email has an address and a subject. Delivery history is empty.',
    'The invoice status is proposed and the ledger has no posted record.',
    'Someone wrote “done” in a file cell, but there is no server result.',
    'The editor preview shows three changes. The app has no save response.',
    'The download returned an error and the activity list still shows an incomplete export.',
    'The request timed out after approval and no final status was returned.',
)

TRAIN_EXPORT = (
    ('Inspect {doc}, then give me the findings in an XLSX.', ('review_file', 'export_xlsx')),
    ('The attachment is {doc}. Read it and make an Excel copy of your findings.', ('review_file', 'export_xlsx')),
    ('Review {doc}. I only need a workbook of the results after you read it.', ('review_file', 'export_xlsx')),
    ('Analyze {doc} and hand back an editable spreadsheet of your review.', ('review_file', 'export_xlsx')),
    ('Extract what you can from {doc}. Save the review as PDF.', ('review_file', 'export_pdf')),
    ('First inspect {doc}; then make a printable PDF of the summary.', ('review_file', 'export_pdf')),
    ('Just review {doc} in this chat. A download is unnecessary.', ('review_file',)),
    ('Read {doc} and stop there. I do not need Excel exported.', ('review_file',)),
    ('I need a review of {doc}, then ask for my approval before importing any rows.', ('review_file', 'request_approval')),
    ('Summarize {doc} and make a workbook for review. Leave any import for a separate approval.', ('review_file', 'export_xlsx')),
    ('Read {doc} and put the findings into Excel. Ask me before saving anything to the database.', ('review_file', 'export_xlsx', 'request_approval')),
)

TRAIN_CLARIFICATION = (
    'Please handle {ambiguity}. Before picking anything, find out what I meant.',
    'Here is the issue: {ambiguity}. Stop and ask for the missing detail.',
    'I need help with {ambiguity}. Ask a question before selecting a target.',
    'A teammate handed over {ambiguity}. Get enough information to scope the operation first.',
    'Act only after resolving {ambiguity}. What should I specify?',
)

TRAIN_REPORT_BOUNDARY = (
    ('Show {report}. Separately there is {ambiguity}; ask before doing that part.', ('read', 'clarify')),
    ('Get {report} for the daily check. There is also {ambiguity}; do not guess.', ('read', 'clarify')),
    ('Begin with {ambiguity} and ask what is missing. After that I also need {report}.', ('clarify', 'read')),
    ('Run {report} and leave it in Excel. There is also {ambiguity}; ask me about that.', ('read', 'export_xlsx', 'clarify')),
)

# Authored separately from the training templates. Keep answers ordered.
HOLDOUT = (
    ('I dropped an agreement into the thread. Inspect the text and hand me an .xlsx of the findings, without touching the contracts.', ('review_file', 'export_xlsx')),
    ('Open the attachment and return a workbook with your review in it. This is for discussion only.', ('review_file', 'export_xlsx')),
    ('Read the uploaded report and then package the findings in a printable document as PDF.', ('review_file', 'export_pdf')),
    ('Take a look at the upload. A reply in this thread is enough. Cancel the Excel idea.', ('review_file',)),
    ('I only want your assessment of this attachment. Skip the download entirely.', ('review_file',)),
    ('Please scan the spreadsheet first and ask for explicit approval before applying it.', ('review_file', 'request_approval')),
    ('Inspect the attachment, produce the worksheet with your findings, then ask before changing any workspace records.', ('review_file', 'export_xlsx', 'request_approval')),
    ('The analysis of the uploaded contract is already in the last message. No rerun. Hand it back as an xlsx.', ('export_xlsx',)),
    ('Reuse the figures above. Give me a PDF to print, with no fresh lookups.', ('export_pdf',)),
    ('The vendor and the reseller share the same name in these records. Which entry are we editing? The request never said.', ('clarify',)),
    ('Set the new due date to next Tuesday, but I have not told you which of the similarly named agreements I mean.', ('clarify',)),
    ('One file is from this month, one is from last month; export the right one. I have not said which month the buyer wants.', ('clarify',)),
    ('Could you connect renewals approaching expiry with unpaid billing? I have not decided whether the matching key should be account or invoice.', ('clarify',)),
    ('I want the renewals due this week, and separately I want you to ask me which department the second report should cover.', ('due_list', 'clarify')),
    ('Start with the unpaid invoice list. My note about changing the expiry refers to two different contracts, so resolve that before attempting the change.', ('payments', 'clarify')),
    ('Get the lapsed contracts and make an Excel copy. Also the reschedule target is unclear; ask for the agreement number.', ('lapsed', 'export_xlsx', 'clarify')),
    ('Which renewal do you mean by “the one from yesterday”? Ask me before moving it. I also need the anomaly list.', ('clarify', 'anomalies')),
    ('Show the pairs where the renewal is high risk and that exact renewal has an unpaid sent invoice.', ('risk_unpaid_overlap',)),
    ('Give the at-risk renewals and the unpaid invoices in separate sections. Do not filter either to just the overlap.', ('risk_list', 'payments')),
    ('Look for the renewals due in the next month, follow with the anomalies, and make one Excel report for both.', ('due_list', 'anomalies', 'export_xlsx')),
    ('PDF for two sections, invoices still outstanding first and expired renewals second.', ('payments', 'lapsed', 'export_pdf')),
    ('List the overlapping high-risk renewals with unpaid invoices first and then include all expired contracts as a separate appendix.', ('risk_unpaid_overlap', 'lapsed')),
    ('For my review I need only the overdue renewals. No report file, and no outreach.', ('lapsed',)),
    ('We clicked the approval button on the preview. Has the database confirmed that the import was committed?', ('check_receipt',)),
    ('An upload succeeded and a review table appeared. Can you check whether there is a separate receipt for saving the rows?', ('check_receipt',)),
    ('Someone says the quote went out, but all I see is the draft. Check the actual delivery record.', ('check_receipt',)),
    ('Get my sign-off before sending the prepared reminder to the client.', ('request_approval',)),
    ('The proposed expiry change is correct. Route it through the approval screen before applying it.', ('request_approval',)),
    ('Quote uploaded hai, bas review karo aur findings Excel mein do. Record save mat karo.', ('review_file', 'export_xlsx')),
    ('Do similar renewals hain, main kaunsa move karna chahta hoon pehle poochho.', ('clarify',)),
    ('Report jo upar hai PDF mein chahiye, data dobara mat fetch karo.', ('export_pdf',)),
    ('Approval mil gaya tha. Actual save receipt aaya ya sirf preview dikha?', ('check_receipt',)),
)

HOLDOUT_TURNS = (
    ('I uploaded a renewal workbook and only need it assessed.', ('review_file',), 'Now do the review and give me the result as an Excel download. Do not import.', ('review_file', 'export_xlsx')),
    ('Show lapsed contracts and receivables.', ('lapsed', 'payments'), 'Keep the first section only and hand back a workbook.', ('lapsed', 'export_xlsx')),
    ('This thread has an invoice and a quotation attached.', ('clarify',), 'By “it” I meant the quotation. Please read that, then produce a PDF of the findings.', ('review_file', 'export_pdf')),
    ('The import is awaiting approval.', ('request_approval',), 'The admin approved it a moment ago, but there is still no completion message. Check if the records were saved.', ('check_receipt',)),
    ('Review the upload and produce a PDF.', ('review_file', 'export_pdf'), 'Actually leave the download out. I just want the review.', ('review_file',)),
    ('Check this particular agreement.', ('clarify',), 'We have the reference now, but do not move its renewal date without my formal approval.', ('request_approval',)),
    ('Give me the invoice balances first.', ('payments',), 'Also include the renewals due this week separately, then generate a PDF for both.', ('payments', 'due_list', 'export_pdf')),
    ('There is a due-date report above and a risk report above.', ('clarify',), 'I want one in Excel. I have not decided which one.', ('clarify',)),
)


def read(path):
    return [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines()]


def fingerprint(row):
    return tuple(message['content'].casefold().strip() for message in row['messages'] if message['role'] == 'user')


def build(split, index, prompt, steps, previous=None):
    row = workflow.record(f'v3-{split}', index, prompt, steps)
    if previous:
        first, first_steps = previous
        row['messages'][1:1] = [
            {'role': 'user', 'content': first},
            {'role': 'assistant', 'content': json.dumps({'steps': first_steps}, separators=(',', ':'))},
        ]
    return row


def main():
    old_train = read(PREVIOUS / 'train.jsonl')
    old_validation = read(PREVIOUS / 'validation.jsonl')
    previous_test = read(PREVIOUS / 'test.jsonl')
    targets = []
    for doc in DOCUMENTS:
        targets.extend((template.format(doc=doc), steps, None) for template, steps in TRAIN_EXPORT)
    for ambiguity in AMBIGUITIES:
        targets.extend((template.format(ambiguity=ambiguity), ('clarify',), None) for template in TRAIN_CLARIFICATION)
    for key, phrases in workflow.CATALOGUE.items():
        for index, ambiguity in enumerate(AMBIGUITIES):
            report = phrases[index % len(phrases)]
            for template, steps in TRAIN_REPORT_BOUNDARY:
                targets.append((template.format(report=report, ambiguity=ambiguity),
                                tuple(key if step == 'read' else step for step in steps), None))
    for status in RECEIPTS:
        for question in ('Has that operation actually executed?', 'Verify completion through the actual receipt.', 'Can we confirm the operation succeeded?'):
            targets.append((f'{status} {question}', ('check_receipt',), None))
    for doc in DOCUMENTS:
        original = (f'Look at {doc} and create a report as PDF.', ('review_file', 'export_pdf'))
        for prompt, steps in (
            ('Keep the review step but change the requested file format to Excel.', ('review_file', 'export_xlsx')),
            ('Leave the report as a chat reply instead of making a file.', ('review_file',)),
            ('Keep the PDF format and get my approval before applying anything.', ('review_file', 'export_pdf', 'request_approval')),
        ):
            targets.append((prompt, steps, original))
    for key, phrases in workflow.CATALOGUE.items():
        original = (f'Please list {phrases[0]} for the team.', (key,))
        for prompt, steps in (
            ('Export the same list, as Excel this time.', (key, 'export_xlsx')),
            ('Add a separate section for expired contracts, then save both as PDF.', (key, 'lapsed', 'export_pdf')),
        ):
            if key not in steps[1:]:
                targets.append((prompt, steps, original))
    rng = random.Random(271)
    rng.shuffle(targets)
    expanded = [build('train', i, *case) for i, case in enumerate(targets, 1)]
    train = [
        *old_train,
        *expanded,
    ]
    test = [build('test', i, prompt, steps) for i, (prompt, steps) in enumerate(HOLDOUT, 1)]
    test.extend(build('test', len(HOLDOUT) + i, prompt, steps, (first, first_steps))
                for i, (first, first_steps, prompt, steps) in enumerate(HOLDOUT_TURNS, 1))

    rows = train + old_validation + test + previous_test
    if len({fingerprint(row) for row in rows}) != len(rows):
        raise ValueError('Duplicate user conversations across continuation and evaluation splits.')
    OUTPUT.mkdir(exist_ok=True)
    for split, records in {'train': train, 'validation': old_validation, 'test': test}.items():
        content = ''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in records)
        (OUTPUT / f'{split}.jsonl').write_text(content, encoding='utf-8')
        print(f'{split}: {len(records)} examples, SHA-256 {hashlib.sha256(content.encode()).hexdigest()}')
    print(f'Continuation: {len(expanded)} new examples, {len(old_train)} replayed examples.')


if __name__ == '__main__':
    main()
