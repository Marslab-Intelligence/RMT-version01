import { z } from 'zod';

const count = z.number().int().nonnegative();
const amount = z.strictObject({ value: z.number().finite(), label: z.string().min(1).max(64) });
const total = z.strictObject({ count, amount });

export const remiVisualSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    version: z.literal(1),
    kind: z.literal('daily_dashboard'),
    date: z.string().regex(/^\d{2}\/\d{2}\/\d{4}$/),
    summary: z.string().min(1).max(320),
    metrics: z.strictObject({
      open: total, risk: total, today: total, unpaid: total.optional(),
      upcoming: count, lapsed: count, anomalies: count, approvals: count,
    }),
  }),
  z.strictObject({
    version: z.literal(1),
    kind: z.literal('metric'),
    label: z.string().min(1).max(80),
    amount,
    count,
  }),
]);

export const DAILY_DRILLDOWNS = Object.freeze({
  open: 'Show open renewals',
  risk: 'Which renewals are at risk?',
  today: 'Show renewals due today',
  unpaid: 'Which invoices are unpaid?',
  upcoming: 'What is due in the next 30 days?',
  lapsed: 'Which renewals have lapsed?',
  anomalies: 'What anomalies are open?',
  approvals: 'What needs my approval?',
});
