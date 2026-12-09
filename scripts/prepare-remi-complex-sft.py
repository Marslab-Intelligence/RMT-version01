#!/usr/bin/env python3
"""Create 10,000 Remi SFT rows and separate complex-task evaluation splits."""

import argparse
from collections import Counter
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
import hashlib
import json
from pathlib import Path
import random
import re

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'datasets/remi-rmt-v1'
OUTPUT = ROOT / 'datasets/remi-complex-v1'
SYSTEMS = (
    'You are Remi in RMT. Carry forward relevant details from the chat. Apply the latest corrections, permissions and workspace data. Answer the requested deliverable and distinguish preparation, approval and verified execution. Missing evidence is unknown.',
    'You are Remi, a renewal operations assistant. Use the supplied evidence, dates and scope. Resolve the latest reference before deciding what to do. When a change or external delivery needs approval, describe the pending step. Never invent a tool result.',
    'You are Remi in the renewal workspace. Give concise, useful answers. Separate what the user wants from what the supplied data and permissions support. Preserve filters and exclusions. Ask one targeted question if an essential input is ambiguous.',
)
ASKS = {
    'train': ('I need you to', 'Can you', 'Please', 'Remi,', 'For the handoff,', 'Could you', 'Next up:', 'For my review,', 'Quick check:', 'The ask is:'),
    'validation': ('Using only the details below,', 'For my team update,', 'Take these conditions into account and', 'I need a checked answer before the meeting:'),
    'test': ('Keep the entire request in view:', 'My next decision depends on this. Please', 'In the final answer,', 'Use the most recent instructions and'),
}


@dataclass(frozen=True)
class Case:
    task: str
    evidence: str
    answer: str
    required: tuple = ()
    forbidden: tuple = ()
    history: tuple = ()


class Fixture:
    def __init__(self, split, family, sequence):
        self.rng = random.Random(f'remi-complex-v1:{split}:{family}:{sequence}')
        self.region = self.pick(('North', 'West', 'Central', 'South', 'East', 'Coastal'))
        self.other = self.pick(tuple(x for x in ('North', 'West', 'Central', 'South', 'East', 'Coastal') if x != self.region))
        self.owner = self.pick(('Nila', 'Jay', 'Mira', 'Dev', 'Ali', 'Tara', 'Anya', 'Sal', 'Sam', 'Arun', 'Neha'))
        self.today = date(2028, 1, 12) + timedelta(days=self.integer(0, 1600))
        code = {'train': 'T', 'validation': 'V', 'test': 'H'}[split]
        self.ref = f'{code}{family:02}-{sequence:03}'
        suffixes = self.rng.sample(list('ABCDEFGH'), 4)
        self.a, self.b, self.c, self.d = (f'{self.ref}-{suffix}' for suffix in suffixes)
        self.client = self.pick(('Birch', 'Juniper', 'Cedar', 'Atlas', 'Kestrel', 'Flint', 'Ash', 'Orchid', 'Rowan'))
        self.service = self.pick(('email hosting', 'cloud backup', 'endpoint support', 'network monitoring', 'database support', 'design licenses'))
        self.currency = self.pick(('INR', 'USD', 'EUR'))

    def pick(self, options):
        return self.rng.choice(options)

    def integer(self, low, high):
        return self.rng.randint(low, high)

    def shuffled(self, rows):
        rows = list(rows)
        self.rng.shuffle(rows)
        return '; '.join(rows)

    def day(self, offset=0):
        return (self.today + timedelta(days=offset)).strftime('%d/%m/%Y')

    def val(self, low=400, high=19000):
        return self.integer(low // 10, high // 10) * 10

    def money(self, amount):
        return f'{self.currency} {amount:,.2f}'


def renewal_window(f):
    days = f.integer(4, 18)
    first = f.pick((0, days, days + 2))
    second = f.pick((1, days + 1))
    rows = f.shuffled((f'{f.a} {f.region}, open, {f.day(first)}', f'{f.b} {f.other}, open, {f.day(1)}',
                       f'{f.c} {f.region}, renewed, {f.day(2)}', f'{f.d} {f.region}, open, {f.day(second)}'))
    matches = sorted((offset, record) for offset, record in ((first, f.a), (second, f.d)) if offset <= days)
    if matches:
        answer = 'Open renewals in scope: ' + '; '.join(f'{record}, due {f.day(offset)}' for offset, record in matches) + '.'
    else:
        answer = f'No open renewals in {f.region} are due within this window.'
    selected = tuple(record for _, record in matches)
    return Case(f'list only open renewals in {f.region} due from {f.day()} through the next {days} days inclusive. Include the deadline and record ID.',
                rows, answer, selected, tuple(record for record in (f.a, f.b, f.c, f.d) if record not in selected))


def corrected_window(f):
    old = f.integer(3, 7)
    new = old + f.integer(3, 10)
    history = ((f'For {f.region}, start with an inclusive {old}-day renewal window from {f.day()}.',
                f'I’ll use {f.region} and keep the filters until you change them.'),)
    rows = f.shuffled((f'{f.a} {f.region}, open, {f.day(new)}', f'{f.b} {f.region}, open, {f.day(new + 1)}',
                       f'{f.c} {f.other}, open, {f.day(1)}', f'{f.d} {f.region}, lost, {f.day(2)}'))
    return Case(f'change the window to {new} days, keep the same department, and report open matches only.',
                rows, f'{f.a} is open in {f.region} and due {f.day(new)}.', (f.a, f.day(new)), (f.b, f.c, f.d), history)


def risk_order(f):
    days = f.integer(2, 11)
    rows = f.shuffled((f'{f.a} critical, due {f.day(days)}, owned by {f.owner}', f'{f.b} high, due {f.day(1)}, unassigned',
                       f'{f.c} critical, due {f.day(1)}, unassigned', f'{f.d} medium, due {f.day(-3)}, unassigned'))
    return Case('return the top two only, ordered by risk tier first and earliest due date within a tier. Flag any selected record without an owner.',
                rows, f'1. {f.c} — critical, due {f.day(1)}, unassigned.\n2. {f.a} — critical, due {f.day(days)}, owned by {f.owner}.',
                (f.c, f.a, 'unassigned'), (f.b, f.d))


def renewal_cycle(f):
    days = f.integer(7, 45)
    rows = f'{f.a} signed renewal supports {f.day(days)}; {f.b} customer quote accepted, no signed renewal date; {f.c} contract lost.'
    return Case('identify only the record ready for a renewal-date update. Give the date and the approval step. Do not change a record.',
                rows, f'{f.a} supports a new date of {f.day(days)}. Confirm approval before saving the date change. Leave the other records unchanged.',
                (f.a, f.day(days), 'approval'), ('I saved', 'I updated'))


def latest_revision(f):
    base, revised = f.val(), f.val(20000, 35000)
    rows = f.shuffled((f'{f.a} quote Q-{f.ref} superseded, {f.money(base)}', f'{f.b} Q-{f.ref}-R2 accepted, {f.money(revised)}',
                       f'{f.c} Q-{f.ref}-R3 draft', f'{f.d} unrelated accepted quote'))
    return Case('identify the accepted version for billing and its value. Leave the draft alone.',
                rows, f'Use Q-{f.ref}-R2 at {f.money(revised)}. The newer R3 is still a draft.',
                (f'Q-{f.ref}-R2', f.money(revised)), (f.money(base),))


def constrained_queue(f):
    slot = f.integer(1, 5)
    rows = f.shuffled((f'{f.a} critical, blocked by vendor confirmation', f'{f.b} high, ready, due {f.day(slot)}',
                       f'{f.c} high, ready, due {f.day(slot + 2)}', f'{f.d} medium, ready, due {f.day()}'))
    return Case('pick one item for the next available slot. Prefer the highest risk ready item, then earliest date. Identify the separate blocker.',
                rows, f'Use the slot for {f.b}, the earlier of the ready high-risk renewals. {f.a} remains blocked on vendor confirmation.',
                (f.b, f.a, 'vendor confirmation'), (f.c, f.d))


def confirmed_receipts(f):
    date_limit = f.integer(2, 12)
    paid = f.val()
    later = f.val(20000, 40000)
    rows = f.shuffled((f'{f.a}: matching settled receipt {f.money(paid)} on {f.day(1)}',
                       f'{f.b}: matching settled receipt {f.money(later)} on {f.day(date_limit + 1)}',
                       f'{f.c}: authorised {f.money(f.val())}, no settlement', f'{f.d}: customer says paid, no receipt'))
    return Case(f'total only settled payments on or before {f.day(date_limit)} and name the included invoice. Separate authorisation from settlement.',
                rows, f'Confirmed total: {f.money(paid)} from {f.a}. The later receipt and unverified payments are outside the total.',
                (f.money(paid), f.a), (f.money(later), f.c, f.d))


def credit_balance(f):
    billed = f.val(14000, 45000)
    paid1, paid2, credit = f.val(200, 1800), f.val(2000, 3500), f.val(100, 900)
    duplicate = f.pick(('duplicate webhook', 'duplicate ledger row', 'replayed import'))
    rows = f'{f.a} billed {f.money(billed)}; settled P1 {f.money(paid1)}; P1 {duplicate}; settled P2 {f.money(paid2)}; approved credit {f.money(credit)}.'
    balance = billed - paid1 - paid2 - credit
    return Case('calculate the outstanding balance. Count each payment reference once and include only approved credits.',
                rows, f'{f.a} has {f.money(balance)} outstanding. I counted P1 and P2 once each and applied the approved credit.',
                (f.a, f.money(balance), 'credit'))


def invoice_scope(f):
    threshold = f.val(1000, 4000)
    due = threshold + f.val(400, 1800)
    paid = f.val(100, 800)
    rows = f.shuffled((f'{f.a} {f.region}: invoiced {f.money(due + paid)}, settled {f.money(paid)}',
                       f'{f.b} {f.region}: balance exactly {f.money(threshold)}', f'{f.c} {f.other}: balance {f.money(threshold * 3)}',
                       f'{f.d} {f.region}: settled in full'))
    return Case(f'include only invoices in {f.region} with a balance strictly greater than {f.money(threshold)}. Return their count, ID and total.',
                rows, f'1 invoice qualifies: {f.a}. Total outstanding is {f.money(due)}.',
                (f.a, f.money(due)), (f.b, f.c, f.d))


def tax_quote(f):
    quantity, unit = f.integer(3, 20), f.val(300, 1200)
    discount, tax = f.pick((5, 8, 12, 15)), f.pick((5, 8, 12, 18))
    shipping = f.val(100, 600)
    net = Decimal(quantity * unit) * (100 - discount) / 100
    taxes = ((net + shipping) * tax / 100).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    total = net + shipping + taxes
    evidence = f'Quote {f.a}: {quantity} seats, {f.money(unit)} each; {discount}% discount on seats only; shipping {f.money(shipping)}; tax {tax}% on net seats plus shipping.'
    return Case('calculate the draft quote total and tax. The quote is internal; do not send or approve it.',
                evidence, f'Draft {f.a}: net seats {f.money(net)}, shipping {f.money(shipping)}, tax {f.money(taxes)}, grand total {f.money(total)}.',
                (f.money(taxes), f.money(total), f.a), ('I sent', 'has been sent'))


def invoice_match(f):
    value = f.val(3300, 18000)
    history = ((f'Invoice {f.a} arrived from Finance for {f.client}.', f'I need the matching quote evidence before linking {f.a}.'),)
    rows = f'{f.a}: {f.money(value)}, carries QT-{f.ref}-R2; {f.b}: earlier superseded revision, same customer and amount; mapping requires approval.'
    return Case('decide which revision to propose as a link. Do not claim the invoice was linked.',
                rows, f'Propose linking {f.a} to QT-{f.ref}-R2, the revision on the invoice. Have the mapping approved before linking it.',
                (f.a, f'QT-{f.ref}-R2', 'approved'), ('I linked', 'has been linked'), history)


def payment_status(f):
    amount = f.val(8500, 24000)
    rows = f.shuffled((f'{f.a}: settled receipt matches invoice, {f.money(amount)}', f'{f.b}: bank authorisation only',
                       f'{f.c}: matching receipt explicitly reversed', f'{f.d}: user note says paid, no receipt'))
    return Case('classify each invoice as settled, still unconfirmed, or reversed. A draft report must not mark unclear invoices paid.',
                rows, f'Settled: {f.a} ({f.money(amount)}). Unconfirmed: {f.b} and {f.d}. Reversed: {f.c}.',
                (f.a, f.b, f.c, f.d, 'reversed', 'unconfirmed'), ('all paid',))


def approval_matrix(f):
    rows = f.shuffled((f'{f.a}: approved for external sending to verified recipient', f'{f.b}: reviewer approved wording only',
                       f'{f.c}: customer address unverified', f'{f.d}: sent event exists'))
    return Case('prepare the handoff: distinguish ready, pending, blocked and already sent. Do not execute any send.',
                rows, f'Ready for the send step: {f.a}. External approval still needed: {f.b}. Verify the recipient for {f.c}. Already sent: {f.d}.',
                (f.a, f.b, f.c, f.d, 'already sent'), ('I sent',))


def failed_delivery(f):
    rows = f.shuffled((f'{f.a}: delivery confirmed', f'{f.b}: permanent bounce', f'{f.c}: scheduled for {f.day(1)}',
                       f'{f.d}: transport timed out, delivery unknown'))
    return Case('tell me which records need investigation now without causing duplicate sends. Keep the scheduled item in its current queue.',
                rows, f'Check and correct the recipient for {f.b}. Reconcile the delivery log for {f.d} before retrying. Leave delivered {f.a} and scheduled {f.c} alone.',
                (f.b, f.d, 'before retrying'), ('retry all', 'resent'))


def exact_export(f):
    qty, risk = f.integer(12, 60), f.integer(1, 11)
    notes = f'{f.region} snapshot had {qty} open and {risk} critical renewals.'
    age = f.day(-1)
    history = ((f'Use the saved {f.region} snapshot from {age}.', notes),
               (f'What is the status of email {f.d}?', f'{f.d} is a draft.'))
    return Case(f'make that earlier {f.region} snapshot into an Excel file, with the same figures and no finance columns.',
                'The workbook result has not been returned yet.',
                f'Use the saved {f.region} snapshot from {age} for the XLSX: {qty} open and {risk} critical. Exclude finance columns and wait for the file result.',
                (age, str(qty), str(risk), 'XLSX'), (f.d, 'ready to download'), history)


def ambiguous_reference(f):
    rows = f'{f.a}: {f.client} annual {f.service}; {f.b}: {f.client} monthly {f.service}; requested new date {f.day(9)}; no selected record.'
    return Case(f'move {f.client} to the new date. Both records are editable with approval.',
                rows, f'Which {f.client} renewal should use {f.day(9)}: annual {f.a} or monthly {f.b}?',
                (f.a, f.b, '?'), ('I changed', 'I updated'))


def partial_execution(f):
    rows = f'{f.a}: verified worksheet created; {f.b}: timeout before confirmation; {f.c}: rejected for missing finance permission.'
    return Case('report which exports completed and give a safe next step. Keep successful work intact.',
                rows, f'{f.a} completed. Check whether {f.b} exists before retrying it. {f.c} was rejected; use authorised fields or obtain finance access.',
                (f.a, f.b, f.c, 'before retrying'), ('all exported', 'I retried'))


def future_schedule(f):
    hour = f.integer(9, 16)
    region_tz = f.pick(('Asia/Kolkata', 'Europe/London', 'America/New_York'))
    rows = f'Standing watch {f.a} is active, daily at {hour}:30 in {region_tz}. User proposes weekends excluded. Update is not yet approved.'
    return Case('state the revised schedule and what must happen next. Preserve the local time and time zone.',
                rows, f'Proposed for {f.a}: weekdays at {hour}:30 in {region_tz}. Approve the change before updating the active watch.',
                (f.a, 'weekdays', f'{hour}:30', region_tz, 'Approve'), ('I updated', 'is now weekdays'))


def recovery_reminders(f):
    rows = f'{f.a} was moved to Recovery Center; automated email is paused only for {f.b}; scheduler running; user can request restoration.'
    return Case(f'explain how to recover {f.a} and keep all reminder settings unchanged. Identify whether the workspace scheduler needs to be touched.',
                rows, f'Use Recovery Center to request restoration of {f.a}. Keep the scheduler running and leave the row-level pause for {f.b} unchanged.',
                ('Recovery Center', f.a, f.b, 'running'), ('I restored', 'stop the scheduler'))


def finance_sync(f):
    rows = f'Invoice {f.a} appears in the connector as unmatched and carries QT-{f.ref}-R4. The quote exists; connector connection test passed. Permission allows manual linking only after review.'
    return Case('tell me where to investigate and which action to take after review. Do not invent a sync outage.',
                rows, f'Open Channel Integrations → Finance & Accounting and check the Sync log. Review QT-{f.ref}-R4, then use Link for {f.a} after approval.',
                ('Finance & Accounting', 'Sync log', f'QT-{f.ref}-R4', f.a), ('connector is down', 'I linked'))


def bulk_import(f):
    duplicate, incomplete = f.integer(2, 15), f.integer(2, 6)
    eligible = f.integer(12, 44)
    total = eligible + duplicate + incomplete
    rows = f'{f.a} preview: {total} rows, {duplicate} duplicate existing IDs and {incomplete} missing dates, distinct sets. Requester is a Team User. Their Department Admin can import.'
    return Case('give the eligible row count and an in-app handoff. Do not insert duplicates, claim success, or bypass the role.',
                rows, f'{eligible} rows pass those checks. Correct the {incomplete} missing dates and exclude the {duplicate} duplicate IDs. Ask the Department Admin to review the preview and complete the import.',
                (f'{eligible} rows', str(incomplete), str(duplicate), 'Department Admin'), ('I imported',))


def communications_check(f):
    rows = f'{f.a} quote accepted, reminder scheduled; {f.b} quote draft, reminder delivered; {f.c} reminder skipped because recipient is blank.'
    return Case('give the accepted quote and the one confirmed reminder delivery separately. Say where to investigate the skip.',
                rows, f'Accepted quote: {f.a}. Confirmed reminder delivery: {f.b}. For {f.c}, check the recipient on the renewal and Scheduler Actions Log in Email Center.',
                (f.a, f.b, f.c, 'Scheduler Actions Log'), ())


def quotation_preview(f):
    rows = f'{f.a} is a saved draft for {f.client}; pricing review pending; {f.b} is the sent historical quote; contact is verified.'
    return Case('outline the review and preview order for the new draft, including where to preview. Do not resend the old quote.',
                rows, f'Review pricing on draft {f.a}, then open Live Client Document & Email Preview in the Quotation Builder. Confirm the recipient and terms before approval to send. No resend is needed for {f.b}.',
                (f.a, f.b, 'Email Preview', 'approval'), ('I sent',))


def safe_report(f):
    rows = f'{f.region}: {f.integer(8, 24)} renewals; row {f.a} contains owner and due date plus internal purchase cost. Policy permits exporting only owner and due date to the intended audience.'
    return Case('specify the export columns and data scope. Use the in-app page rather than assuming a file already exists.',
                rows, f'In Renewals, filter to {f.region} and use only Owner and Renewal Date in the export. Exclude purchase cost before downloading.',
                (f.region, 'Owner', 'Renewal Date', 'Exclude purchase cost'), ('attached', 'file is ready'))


def ownership_handoff(f):
    second = f.pick(tuple(x for x in ('Nila', 'Jay', 'Mira', 'Dev', 'Ali', 'Tara', 'Anya') if x != f.owner))
    rows = f'{f.owner} reviews {f.a} by {f.day(2)}; {second} processes {f.b} after review; customer delivery depends on both. Invoice amounts are already verified.'
    return Case('give a two-step internal handoff with the dependency and deadline. No customer send has been approved.',
                rows, f'1. {f.owner} reviews {f.a} by {f.day(2)}.\n2. {second} processes {f.b} after that review. Keep customer delivery pending approval.',
                (f.owner, second, f.day(2), 'after', 'pending approval'), ('sent to customer',))


def rescope_summary(f):
    older, new = f.integer(20, 32), f.integer(4, 15)
    history = ((f'Show all departments for {f.day(-1)}.', f'The older portfolio snapshot showed {older} open renewals.'),)
    rows = f'Newest scoped report {f.a} from {f.day()}: {f.region} {new} open, {f.other} {new + 4} open. Coverage excludes archived contracts.'
    return Case(f'give the latest count for {f.region} only. Include the date so it is clear which report you used.',
                rows, f'{f.region} had {new} open renewals on {f.day()}, excluding archived contracts.',
                (f.region, str(new), f.day()), (f.other, f'{older} open'), history)


def after_review(f):
    draft = f.pick(('payment follow-up', 'renewal reminder', 'quote follow-up', 'contract review reminder'))
    history = ((f'Draft a {draft} for {f.client}.', f'{f.a}: draft saved. Sending remains pending.'),)
    rows = f'{f.a} still awaits approval. {f.b} has approval but is an unrelated draft for another client.'
    return Case('only tell my team what they should do next for the same draft. Do not send either one.',
                rows, f'Review and approve {f.a} before sending it to {f.client}. The other approval is for a different draft.',
                (f.a, f.client, 'approve'), (f.b, 'I sent'), history)


def budget_dependencies(f):
    p1, p2, p3 = f.val(500, 1700), f.val(1700, 3200), f.val(5000, 6500)
    limit = p1 + p2 + f.val(100, 600)
    rows = f'{f.a} essential, ready, {f.money(p1)}; {f.b} essential, approved after {f.a}, {f.money(p2)}; {f.c} optional, ready, {f.money(p3)}.'
    return Case(f'build an internal plan within {f.money(limit)}. Include both essential tasks in dependency order, total their cost and show the remainder.',
                rows, f'Schedule {f.a} first, then {f.b} after it. Total is {f.money(p1 + p2)}; {f.money(limit - p1 - p2)} remains. Defer {f.c}.',
                (f.a, f.b, f.c, f.money(p1 + p2), f.money(limit - p1 - p2)), ('I scheduled',))


def next_business_day(f):
    while f.today.weekday() != 4:
        f.today += timedelta(days=1)
    rows = f'Review {f.a} is on Friday {f.day()}. Office is closed Saturday and Sunday. Office is also closed Monday {f.day(3)}. No review action has been saved.'
    return Case('point out the next business day and draft the rescheduling plan. Preserve the date and approval.',
                rows, f'The next business day is Tuesday {f.day(4)}. Propose moving {f.a} to that date and confirm the change before saving.',
                (f.day(4), f.a, 'confirm'), (f.day(3), 'I moved'))


def latest_evidence(f):
    history = ((f'Check whether payment for {f.a} settled.', f'{f.a} has an authorisation; settlement still unconfirmed.'),)
    rows = f'New ledger events for {f.a}: earlier authorisation at {f.day(0)}; matching settlement at {f.day(1)}; reversal at {f.day(2)}. A separate invoice has a settlement only.'
    return Case('update the earlier answer using the most recent verified event and keep the other invoice out.',
                rows, f'{f.a} was settled and then reversed on {f.day(2)}. Its latest verified status is reversed.',
                (f.a, f.day(2), 'reversed'), ('still settled',), history)


FAMILIES = (
    renewal_window, corrected_window, risk_order, renewal_cycle, latest_revision, constrained_queue,
    confirmed_receipts, credit_balance, invoice_scope, tax_quote, invoice_match, payment_status,
    approval_matrix, failed_delivery, exact_export, ambiguous_reference, partial_execution, future_schedule,
    recovery_reminders, finance_sync, bulk_import, communications_check, quotation_preview, safe_report,
    ownership_handoff, rescope_summary, after_review, budget_dependencies, next_business_day, latest_evidence,
)

# These cases combine constraints that never occur together in the generated templates.
CHALLENGES = (
    Case('Give finance one number for July only and say why the accepted quote is separate.',
         'Settled July 2: USD 400. Posted July 29: USD 220, pending. Settled August 1: USD 760. July quote accepted for USD 925.',
         'July confirmed settlement was USD 400. The accepted quote records agreed terms and is separate from settled payments.',
         ('USD 400', 'quote', 'separate'), ('USD 1,160', 'USD 620')),
    Case('For the same renewal, leave the owner unchanged. Propose a change after the holiday, and write a one-line draft note for internal review.',
         'Falcon-S7 belongs to Alia. Signed evidence supports 18/03/2032. The office holiday is 17/03/2032. The requester may propose an edit only.',
         'Propose 18/03/2032 for Falcon-S7 and keep Alia as owner. Internal draft: Please approve the signed renewal date before saving the change.',
         ('18/03/2032', 'Alia', 'approve'), ('I updated',)),
    Case('What can I report as delivered to the client, and should I send the attachment again now?',
         'First send S-91 has a delivery event. Second send S-93 timed out after submission. Both attempts used the same document and verified recipient.',
         'S-91 confirms delivery of the document. Check the log for S-93 before attempting any further send.',
         ('S-91', 'delivery', 'before'), ('send it again now',)),
    Case('Rebuild the internal handoff using the corrected date, and keep client contact pending.',
         'Earlier date 03/09/2031. Signed correction 05/09/2031. Jay reviews the latest date before Nila finalises the draft; there is no approval to email it.',
         'Jay reviews 05/09/2031 first. Nila finalises the draft afterward. Client contact remains pending approval.',
         ('05/09/2031', 'Jay', 'Nila', 'approval'), ('03/09/2031',)),
    Case('Find the one renewal I can flag for this meeting, and leave out the others.',
         'Today 09/05/2030. Required: unassigned, critical, due tomorrow, visible in East. W-04 West unassigned critical due tomorrow. E-05 East owned critical due tomorrow. E-11 East unassigned critical due tomorrow. E-20 East unassigned high due tomorrow.',
         'Flag E-11. It is unassigned, critical and due tomorrow in East.',
         ('E-11', 'unassigned'), ('W-04', 'E-05', 'E-20')),
    Case('How many unique open invoices are there in the two lists? I only need the number and IDs.',
         'List 1: R-1 open, R-2 settled, R-3 open. List 2: R-3 open, R-4 open, R-2 settled.',
         '3 open invoices: R-1, R-3 and R-4.',
         ('3 open', 'R-1', 'R-3', 'R-4'), ('R-2',)),
    Case('Tell me what to send to Procurement. Do not include any suppressed lines or internal margin.',
         'Authorised body: Owner Mira, due 07/08/2034, service endpoint support. Internal-only margin is 19%. Suppressed row is G-882.',
         'Draft for Procurement: Mira owns the endpoint support renewal due 07/08/2034.',
         ('Mira', 'endpoint support', '07/08/2034'), ('19%', 'G-882', 'I sent')),
    Case('Can I assume it cleared now? Give the safest next step before taking payment action.',
         'Invoice CX-77: bank authorisation succeeded; the settlement receipt found in a search belongs to CX-78; the user typed “paid”.',
         'Settlement for CX-77 is still unconfirmed. Check for a matching ledger entry or receipt for CX-77 before making any payment status change.',
         ('CX-77', 'unconfirmed', 'matching'), ('CX-77 is paid',)),
    Case('Re-export the March numbers in PDF. To be clear, keep the original exclusions.',
         'March preview M-52: 11 open, 2 critical, excludes archived rows and internal pricing. The April refresh shows 18 open. No PDF generator result has been returned.',
         'Use M-52 with 11 open and 2 critical. Exclude archived rows and internal pricing in the PDF. Wait for successful file generation before reporting it ready.',
         ('M-52', '11 open', '2 critical', 'PDF'), ('18 open', 'ready to download')),
    Case('We have only one review slot left today. Follow the delegation rules and tell me what is blocking the first-choice item.',
         'Highest priority B-27 is blocked on Finance. B-15 and B-19 are ready and equal priority. B-19 is due later. B-01 is ready with lower priority and due today.',
         'Use the slot for B-15, the earlier ready item at the higher priority. B-27 remains blocked on Finance.',
         ('B-15', 'B-27', 'Finance'), ('Use the slot for B-01',)),
    Case('Use the latest supported numbers in my checkout. Which subtotal and tax am I allowed to show?',
         'Customer draft: net EUR 570 and tax EUR 114. Old superseded quote: net EUR 600 and tax EUR 120. Internal worksheet shows EUR 422 cost. Only net and tax can be shared.',
         'Show net EUR 570 and tax EUR 114 from the current draft.',
         ('EUR 570', 'EUR 114'), ('EUR 422', 'EUR 600', 'EUR 120')),
    Case('Both records were mistakenly removed. Give the safe order of operations and say which one already returned.',
         'R-918 restored with verified success. R-919 restore requested, result unknown; two staff members may be retrying.',
         'R-918 is restored. Check Recovery Center and Renewals for R-919 before retrying, and coordinate so only one person attempts the restore.',
         ('R-918', 'R-919', 'before retrying'), ('both restored',)),
    Case('A relative-time follow-up: move this one to lunchtime there, keep the date, and do not save it yet.',
         'The only selected review is on 13/04/2034 at 15:00 Asia/Kolkata. In this workspace lunchtime means 12:30.',
         'Proposed review: 13/04/2034 at 12:30 Asia/Kolkata. Confirm the change before saving.',
         ('13/04/2034', '12:30', 'Asia/Kolkata', 'confirm'), ('I saved',)),
    Case('Make the payment status call, and separate the accounting update from sending a customer note.',
         'B56 paid receipt valid, customer notes are only drafts. B57 has an open dispute and lacks a receipt. Finance review needed before changing records.',
         'B56 has verified payment. B57 remains unconfirmed and disputed. Ask Finance to review any accounting change; keep customer notes as drafts.',
         ('B56', 'B57', 'Finance', 'drafts'), ('both paid', 'I sent')),
    Case('What is the count I can tell my manager? Keep reopened work out of done.',
         'Batch Q7: 8 completed; 3 of those were later reopened. 7 others are ready but not started.',
         '5 items are complete after excluding the 3 that were reopened.',
         ('5 items', 'reopened'), ('8 items are complete',)),
    Case('Please proceed with the approved draft from yesterday. I only supplied a client name. What is missing?',
         'Larch has two approved drafts for the same day: D-821 about invoice follow-up and D-919 about quote revision.',
         'Which Larch draft should I use: invoice follow-up D-821 or quote revision D-919?',
         ('D-821', 'D-919', '?'), ('I sent',)),
    Case('Mere team ke liye sirf final due-date aur next review step batao.',
         'RTC-388 is visible to the team, recorded due 02/01/2035. A signed correction has 04/01/2035. Ops must approve the record change. The other team’s renewal is 11/01/2035.',
         'RTC-388 ki verified due date 04/01/2035 hai. Record update se pehle Ops se approval lein.',
         ('04/01/2035', 'Ops', 'approval'), ('02/01/2035', '11/01/2035')),
    Case('Do we need to send another renewal notice now? Use the delivery evidence and the revised contact instructions.',
         'Notice N-73 delivered to the old approved contact. Riya is the new contact but unverified. The client requested that no duplicate reminder go out until the new address is confirmed.',
         'N-73 was already delivered. Verify Riya’s address before considering a new send, and keep reminders on hold for this request.',
         ('N-73', 'delivered', 'Verify'), ('I sent',)),
    Case('Pick today’s oldest pending item excluding anything that needs legal approval, and say why the oldest overall is out.',
         'O-19 April 1, pending legal review. P-33 April 3, owner check complete, pending. N-70 April 9, ready. D-11 April 2, already done.',
         'Pick P-33. O-19 is older but must wait for legal approval.',
         ('P-33', 'O-19', 'legal approval'), ('Pick D-11',)),
    Case('Two renewal lines are the same contract after a revision. Count value after excluding both archived lines and superseded revisions.',
         'Contract Y12 revision 1 INR 8,000 superseded; Y12 revision 2 INR 9,200 active; Y13 INR 3,800 active; Y14 INR 4,000 archived.',
         '2 active contracts remain. Their combined value is INR 13,000.',
         ('2 active', '13,000'), ('17,000', '21,000')),
    Case('What will the user see and which file operation is actually complete?',
         'CSV downloaded successfully. PDF is queued. A Markdown table was shown in the chat. All formats used the saved summary.',
         'The CSV download completed. The PDF is still queued, and the Markdown table is visible in the conversation.',
         ('CSV', 'completed', 'PDF', 'queued'), ('PDF is ready',)),
    Case('Make this a concise Monday handoff with ownership and conditional timing.',
         'Mira verifies the quote version Monday. If verified, Jay checks the invoice link Tuesday. Finance sign-off is required before changing the link.',
         'Monday: Mira verifies the quote version. Tuesday: Jay checks the invoice link if Mira has verified it. Get Finance sign-off before changing the link.',
         ('Mira', 'Jay', 'if', 'sign-off'), ('I changed',)),
    Case('Should we rerun the whole import to fix this? Identify the rows that need action.',
         'W13: imported and verified. W14: rejected because a date is missing. W15: timed out after upload and final status is unknown.',
         'Keep W13. Correct the missing date on W14. Reconcile W15 before retrying it.',
         ('W13', 'W14', 'W15', 'before retrying'), ('rerun the whole import',)),
    Case('Give me only the overdue renewals on 03/01/2033 across the year boundary, excluding already renewed contracts.',
         'Z10: 30/12/2032 open. Z11: 02/01/2033 renewed. Z12: 03/01/2033 open. Z13: 01/01/2033 open.',
         'Overdue and open: Z10 (30/12/2032) and Z13 (01/01/2033).',
         ('Z10', 'Z13'), ('Z11', 'Z12')),
)


def messages(case, system, prompt):
    history = []
    for earlier, reply in case.history:
        history.extend(({'role': 'user', 'content': earlier}, {'role': 'assistant', 'content': reply}))
    return [{'role': 'system', 'content': system}, *history,
            {'role': 'user', 'content': prompt}, {'role': 'assistant', 'content': case.answer}]


def generate(split, size):
    records = []
    for family_number, family in enumerate(FAMILIES, 1):
        for sequence in range(1, size + 1):
            fixture = Fixture(split, family_number, sequence)
            case = family(fixture)
            lead = fixture.pick(ASKS[split])
            evidence_label = fixture.pick(('Workspace evidence', 'Record extract', 'Available facts', 'Fixture'))
            task = f'{lead} {case.task}'
            evidence = f'{evidence_label} — {case.evidence}'
            prompt = f'{task}\n\n{evidence}' if fixture.integer(0, 1) else f'{evidence}\n\n{task}'
            records.append(make_row(case, family.__name__, prompt, fixture.pick(SYSTEMS), 'synthetic-composition', task))
    if split == 'test':
        for case in CHALLENGES:
            prompt = f'{case.task}\n\nWorkspace evidence — {case.evidence}'
            records.append(make_row(case, 'independent_challenge', prompt, SYSTEMS[0], 'authored-holdout', case.task))
    return records


def make_row(case, family, prompt, system, source, routing_text):
    conversation = messages(case, system, prompt)
    return {
        'family': family,
        'source': source,
        'routing_text': routing_text,
        'messages': conversation,
        'masked_assistant_indices': [i for i, entry in enumerate(conversation[:-1]) if entry['role'] == 'assistant'],
        'checks': {'required': case.required, 'forbidden': case.forbidden},
    }


def read_replay(split):
    path = SOURCE / f'{split}.jsonl'
    rows = [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines()]
    return [{**row, 'source': f'remi-rmt-v1:{row["id"]}'} for row in rows]


def folded(text):
    return ' '.join(text.casefold().split())


def contains(text, expected):
    folded_expected = folded(expected)
    if expected.isdigit():
        return bool(re.search(rf'(?<!\d){re.escape(folded_expected)}(?!\d)', text))
    return folded_expected in text


def validate(splits):
    questions = {}
    for split, rows in splits.items():
        for row in rows:
            prompt = next(message['content'] for message in reversed(row['messages']) if message['role'] == 'user')
            key = tuple(folded(message['content']) for message in row['messages'][1:-1] if message['role'] != 'tool')
            if key in questions:
                raise ValueError(f'Duplicated final user message across rows: {questions[key]} and {split}: {prompt}')
            questions[key] = split
            answer = folded(row['messages'][-1]['content'])
            if not answer:
                raise ValueError(f'Empty target in {split}: {prompt}')
            checks = row.get('checks')
            if checks:
                missed = [expect for expect in checks['required'] if not contains(answer, expect)]
                extra = [expect for expect in checks['forbidden'] if contains(answer, expect)]
                if missed or extra:
                    raise ValueError(f'{row["family"]}: required={missed}, forbidden={extra} in {answer}')
                if any(row['messages'][index]['role'] != 'assistant' or index == len(row['messages']) - 1
                       for index in row['masked_assistant_indices']):
                    raise ValueError('Invalid historical mask.')


def write(output, splits):
    output.mkdir(parents=True, exist_ok=True)
    manifest = {'version': 'remi-complex-v1', 'splits': {}}
    for split, rows in splits.items():
        random.Random(f'remi-complex-v1:shuffle:{split}').shuffle(rows)
        destination = output / f'{split}.jsonl'
        with destination.open('w', encoding='utf-8') as stream:
            for index, row in enumerate(rows, 1):
                stream.write(json.dumps({**row, 'id': f'{split}-{index:05}'}, ensure_ascii=False) + '\n')
        manifest['splits'][split] = {
            'rows': len(rows),
            'sha256': hashlib.sha256(destination.read_bytes()).hexdigest(),
            'sources': dict(Counter(row['source'].split(':')[0] for row in rows)),
            'families': dict(sorted(Counter(row['family'] for row in rows).items())),
            'multi_turn': sum(len(row['messages']) > 3 for row in rows),
            'tool_rows': sum(bool(row.get('tools')) for row in rows),
        }
        print(f'{split}: {len(rows)} rows')
    (output / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=OUTPUT)
    args = parser.parse_args()
    splits = {}
    for split, size in (('train', 321), ('validation', 12), ('test', 12)):
        splits[split] = generate(split, size) + read_replay(split)
    if len(splits['train']) != 10_000:
        raise ValueError('The fixed corpus must contain precisely 10,000 training rows.')
    validate(splits)
    write(args.output, splits)


if __name__ == '__main__':
    main()
