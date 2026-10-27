// Finds the header row and works out which file column is which RMT field, from the header words AND the cell contents.
import crypto from 'crypto';
import { FIELDS, NOT_RENEWAL_DATE, normHeader } from './fields.js';
import { isBlank, parseDate, parseEmails, parsePhone, parseMoney, parsePlan, parseConfirmation, similarity } from './normalize.js';

const SYN_SET = new Map();
for (const f of FIELDS) for (const s of f.syn) SYN_SET.set(normHeader(s), f.key);

const cellStr = (c) => (c === null || c === undefined ? '' : String(c).trim());
const looksNumeric = (s) => /^[\s₹$€£\-+(]*[\d.,]+[)\s]*(k|l|cr|m)?$/i.test(s);

function headerScore(cells) {
  let hits = 0, texty = 0;
  const seen = new Set();
  for (const c of cells) {
    const s = cellStr(c);
    if (!s) continue;
    if (!looksNumeric(s) && !parseDate(s) && s.length < 60) texty++;
    const n = normHeader(s);
    if (SYN_SET.has(n)) hits += 3;
    else if (n.split(' ').some(t => t.length > 3 && [...SYN_SET.keys()].some(k => k === t))) hits += 1;
    seen.add(n);
  }
  return hits + texty * 0.5 + (seen.size === cells.filter(c => cellStr(c)).length ? 1 : 0);
}

/** Locate the header row (reports often have a title block above it) and drop footer/total rows. */
export function locateTable(rows) {
  let working = rows;
  // Sideways file: field names run down the first column
  const firstCol = rows.map(r => normHeader(cellStr(r[0])));
  if (rows.length >= 4 && rows.length <= 40 && firstCol.filter(n => SYN_SET.has(n)).length >= 3 && Math.max(...rows.map(r => r.length)) > 2) {
    const width = Math.max(...rows.map(r => r.length));
    working = Array.from({ length: width }, (_, c) => rows.map(r => r[c] ?? ''));
  }
  let bestIdx = 0, best = -1;
  const limit = Math.min(working.length, 40);
  for (let i = 0; i < limit; i++) {
    const nonEmpty = working[i].filter(c => cellStr(c)).length;
    if (nonEmpty < 2) continue;
    const sc = headerScore(working[i]) + nonEmpty * 0.2 - i * 0.05;
    if (sc > best) { best = sc; bestIdx = i; }
  }
  const headerRow = working[bestIdx] || [];
  const width = Math.max(headerRow.length, ...working.slice(bestIdx + 1, bestIdx + 200).map(r => r.length), 0);
  const headers = Array.from({ length: width }, (_, i) => cellStr(headerRow[i]));
  const data = [];
  const dataRows = working.slice(bestIdx + 1);
  dataRows.forEach((r, i) => {
    const cells = Array.from({ length: width }, (_, c) => r[c] ?? '');
    const nonEmpty = cells.filter(c => cellStr(c)).length;
    if (!nonEmpty) return;
    const first = cells.find(c => cellStr(c)) ?? '';
    if (/^(grand\s+)?(sub\s*)?total\b|^summary\b|^page \d+/i.test(cellStr(first)) && nonEmpty <= 3) return; // totals / footers
    if (cells.every((c, k) => cellStr(c) === headers[k])) return; // repeated header (multi-page exports)
    data.push({ rowNumber: bestIdx + 2 + i, cells });
  });
  return { headerRowIndex: bestIdx, headers, data, transposed: working !== rows };
}

function columnProfile(values) {
  const sample = values.filter(v => !isBlank(v)).slice(0, 300);
  const n = sample.length || 1;
  let email = 0, date = 0, phone = 0, money = 0, plan = 0, status = 0, intish = 0, text = 0, longText = 0;
  const distinct = new Set();
  for (const v of sample) {
    const s = cellStr(v); distinct.add(s.toLowerCase());
    if (s.includes('@') && parseEmails(s).emails.length) email++;
    if (parseDate(typeof v === 'number' && v < 20000 ? null : v)) date++;
    if (/^[+\d][\d\s\-()]{6,}$/.test(s) && parsePhone(s)) phone++;
    if (typeof v === 'number' || looksNumeric(s)) { if (parseMoney(v) !== null) money++; if (/^\d{1,4}$/.test(s)) intish++; }
    if (parsePlan(s) && s.length < 20) plan++;
    if (parseConfirmation(s) && s.length < 30) status++;
    if (/[a-z]/i.test(s)) text++;
    if (s.length > 60) longText++;
  }
  return { n: sample.length, email: email / n, date: date / n, phone: phone / n, money: money / n, plan: plan / n, status: status / n, intish: intish / n, text: text / n, longText: longText / n, distinct: distinct.size, sample: sample.slice(0, 6).map(cellStr) };
}

function headerMatch(header, fieldKey, fields = FIELDS) {
  const h = normHeader(header);
  if (!h) return 0;
  const f = fields.find(x => x.key === fieldKey);
  let best = 0;
  for (const raw of f.syn) {
    const s = normHeader(raw);
    if (h === s) { best = 1; break; }
    const ht = h.split(' '), st = s.split(' ');
    if (st.length > 1 && st.every(t => ht.includes(t))) best = Math.max(best, 0.88);
    else if (ht.length > 1 && ht.length <= 4 && ht.includes(s) && s.length > 3) best = Math.max(best, 0.7);
    else {
      const sim = similarity(h, s);
      if (sim >= 0.82 && h.length > 3) best = Math.max(best, sim * 0.85);
    }
  }
  if (fieldKey === 'renewal_date' && NOT_RENEWAL_DATE.some(w => h.includes(w))) best *= 0.15;
  if (fieldKey === 'value' && /(purchase|cost|buy|unit|selling|sale)/.test(h)) best *= 0.4;
  if (fieldKey === 'purchase_cost' && /(sell|sale)/.test(h)) best *= 0.3;
  if (fieldKey === 'client_email' && /(sales|secondary|alt|cc|owner|manager)/.test(h)) best *= 0.55;
  if (fieldKey === 'sales_email' && !/(sales|secondary|alt|cc|second|other|owner|manager|2)/.test(h)) best *= 0.3;
  return best;
}

function contentFit(profile, field) {
  switch (field.type) {
    case 'email': return profile.email > 0.6 ? 0.55 + profile.email * 0.35 : 0;
    case 'date': return profile.date > 0.7 ? 0.45 + profile.date * 0.3 : 0;
    case 'phone': return profile.phone > 0.7 && profile.email < 0.2 && profile.date < 0.3 ? 0.4 + profile.phone * 0.35 : 0;
    case 'money': return profile.money > 0.8 && profile.date < 0.3 && profile.phone < 0.5 ? 0.3 : 0;
    case 'int': return profile.intish > 0.9 ? 0.2 : 0;
    case 'plan': return profile.plan > 0.7 ? 0.6 : 0;
    case 'status': return profile.status > 0.7 && profile.distinct <= 12 ? 0.5 : 0;
    default: return 0;
  }
}

export function mapColumns(headers, data, extraFields = [], learnedMappings = {}) {
  const ALL = [...FIELDS, ...extraFields];
  const profiles = headers.map((_, c) => columnProfile(data.slice(0, 400).map(r => r.cells[c])));
  const candidates = [];
  headers.forEach((h, c) => {
    if (!h && profiles[c].n === 0) return;
    const nh = normHeader(h);
    // 1. Self-Learning Schema Memory: If this header was confirmed in a previous import by this tenant, match with 100% confidence
    if (nh && learnedMappings && learnedMappings[nh]) {
      const learnedField = learnedMappings[nh].field;
      if (ALL.some(f => f.key === learnedField)) {
        candidates.push({ c, field: learnedField, score: 1.0, by: 'learned' });
      }
    }
    for (const f of ALL) {
      const hs = headerMatch(h, f.key, ALL);
      const cs = contentFit(profiles[c], f);
      let score = hs > 0 ? hs * 0.78 + (cs ? 0.22 * Math.max(cs, 0.6) : (f.type === 'text' ? 0.1 : -0.08 * (profiles[c].n ? 1 : 0))) : cs * 0.62;
      // A header says "email" but the cells aren't emails (or it says "date" but they aren't dates) — don't trust it
      if (hs > 0 && ['email', 'date'].includes(f.type) && profiles[c].n > 2 && profiles[c][f.type] < 0.3) score *= 0.5;
      if (score >= 0.4) candidates.push({ c, field: f.key, score: Math.min(0.99, Math.max(0, score)), by: hs > 0 ? (cs ? 'header+content' : 'header') : 'content' });
    }
  });
  candidates.sort((a, b) => b.score - a.score);
  const usedCol = new Set(), usedField = new Set(), assign = {};
  for (const cand of candidates) {
    if (usedCol.has(cand.c) || usedField.has(cand.field)) continue;
    assign[cand.c] = cand; usedCol.add(cand.c); usedField.add(cand.field);
  }
  // Fallback: a currency-looking column with a money-ish heading that nothing else claimed is the contract value
  if (!usedField.has('value')) {
    const hint = /\b(amt|amount|inr|rs|usd|eur|gbp|aed|price|total|value|fee|charges?|revenue|cost|billing)\b/;
    const free = headers.map((h, c) => c).filter(c => !usedCol.has(c) && profiles[c].money > 0.8 && profiles[c].date < 0.3 && profiles[c].phone < 0.5);
    const hinted = free.filter(c => hint.test(normHeader(headers[c])));
    const pick = hinted.length ? hinted[0] : (free.length === 1 && profiles[free[0]].intish < 0.9 ? free[0] : null);
    if (pick !== null) { assign[pick] = { c: pick, field: 'value', score: hinted.length ? 0.72 : 0.5, by: 'content' }; usedCol.add(pick); usedField.add('value'); }
  }
  return headers.map((h, c) => {
    const a = assign[c];
    const alts = candidates.filter(x => x.c === c && (!a || x.field !== a.field)).slice(0, 3).map(x => ({ field: x.field, confidence: Math.round(x.score * 100) }));
    return { index: c, header: h || `(column ${c + 1}, no heading)`, sample: profiles[c].sample, filled: profiles[c].n, field: a ? a.field : null, confidence: a ? Math.round(a.score * 100) : 0, by: a ? a.by : null, alternatives: alts };
  }).filter(col => col.filled > 0 || col.field);
}

export function signatureOf(headers) {
  return crypto.createHash('sha1').update(headers.map(normHeader).filter(Boolean).sort().join('|')).digest('hex');
}
