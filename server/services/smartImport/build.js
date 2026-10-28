// Turns mapped file rows into clean renewal records and runs the "intelligence layer":
// validation, smart fill, duplicate detection (file + database), anomaly checks and a data-quality score.
import { FIELDS, FIELD_BY_KEY, DEFAULT_REQUIRED } from './fields.js';
import { isBlank, parseDate, detectDayFirst, parseMoney, parsePhone, parseEmails, parsePlan, parseConfirmation, parseInteger, cleanText, normName, similarity } from './normalize.js';

const TEXT = ['client_name', 'service', 'owner', 'product', 'vendor', 'description', 'entity', 'reference_id', 'invoice_number', 'quotation_number', 'client_address'];
const MONEY = ['value', 'purchase_cost', 'sales_cost'];
const dayNum = (iso) => Math.floor(Date.parse(iso) / 86400000);
const todayIso = () => new Date().toISOString().slice(0, 10);
const median = (arr) => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const flat = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const ALIAS = { contact_person: 'owner', client: 'client_name', category_id: 'service', service_id: 'service', invoice_no: 'invoice_number' };

export const requiredFor = (tenantRequired) => {
  const list = (Array.isArray(tenantRequired) && tenantRequired.length ? tenantRequired : DEFAULT_REQUIRED).map(f => ALIAS[f] || f);
  return [...new Set(['client_name', 'service', 'renewal_date', ...list])].filter(f => FIELD_BY_KEY[f]);
};

export function buildPreview({ data, mapping, options = {}, ctx }) {
  const today = ctx.today || todayIso();
  const customDefs = ctx.customFields || [];
  const customByKey = new Map(customDefs.map(d => [`custom:${d.key}`, d]));
  const required = [...requiredFor(ctx.requiredFields), ...customDefs.filter(d => d.required).map(d => `custom:${d.key}`)];
  const colOf = {};
  for (const [col, field] of Object.entries(mapping || {})) if (field && (FIELD_BY_KEY[field] || customByKey.has(field))) colOf[field] = +col;
  const mappedFields = Object.keys(colOf);

  // Day/month order: look at the actual renewal-date column
  let dayFirst = options.dayFirst;
  let dayFirstCertain = options.dayFirst !== undefined && options.dayFirst !== null;
  if (dayFirst === undefined || dayFirst === null) {
    const det = colOf.renewal_date !== undefined ? detectDayFirst(data.map(r => r.cells[colOf.renewal_date])) : { dayFirst: true, certain: true };
    dayFirst = det.dayFirst; dayFirstCertain = det.certain;
  }

  // Lookups for smart-fill and duplicate matching
  const catByName = new Map();
  for (const c of ctx.categories || []) catByName.set(normName(c.name) || flat(c.name), c);
  const serviceMap = options.serviceMap || {};

  const existing = ctx.existing || [];
  const exByClient = new Map(), exByPrefix = new Map(), exById = new Map();
  for (const e of existing) {
    e._n = normName(e.client_name);
    (exByClient.get(e._n) || exByClient.set(e._n, []).get(e._n)).push(e);
    const pk = e._n.slice(0, 4);
    (exByPrefix.get(pk) || exByPrefix.set(pk, []).get(pk)).push(e);
    for (const k of ['reference_id', 'invoice_number', 'quotation_number']) {
      const v = flat(e[k]); if (v.length >= 4) (exById.get(v) || exById.set(v, []).get(v)).push(e);
    }
  }
  const clientFill = new Map(); // normalised client -> { client_email, contact_number, owner, sales_email }
  for (const e of existing) {
    const cur = clientFill.get(e._n) || {};
    for (const k of ['client_email', 'contact_number', 'owner', 'sales_email']) if (!cur[k] && e[k]) cur[k] = e[k];
    clientFill.set(e._n, cur);
  }

  const stats = { emailLower: 0, domainFixed: 0, datesConverted: 0, ambiguousDates: 0, moneyCleaned: 0, phoneCleaned: 0, textCleaned: 0, smartFilled: 0, valueInferred: 0, defaulted: 0, serviceMatched: 0 };
  const rows = [];
  const fileSeen = new Map(); // normalised client -> rows (for in-file duplicates)
  const fileIds = new Map();
  const values = [];

  for (const src of data) {
    const rn = src.rowNumber;
    const ov = (options.overrides || {})[rn] || {};
    const rec = {};
    const issues = [];  // blocks import of this row
    const notes = [];   // warnings / auto fixes shown to the user
    const filled = [];
    const get = (field) => {
      if (ov[field] !== undefined && ov[field] !== '') return ov[field];
      return colOf[field] !== undefined ? src.cells[colOf[field]] : undefined;
    };

    for (const f of TEXT) { const raw = get(f); const c = cleanText(raw); if (!isBlank(raw) && String(raw).trim() !== c) stats.textCleaned++; rec[f] = c; }
    // emails
    const ce = parseEmails(get('client_email'));
    const se = parseEmails(get('sales_email'));
    rec.client_email = ce.emails[0] || '';
    rec.sales_email = se.emails[0] || (ce.emails[1] || '');
    if (ce.fixed || se.fixed) { stats.domainFixed++; notes.push({ type: 'fixed', field: 'client_email', text: 'Email domain typo corrected' }); }
    if (!isBlank(get('client_email')) && String(get('client_email')).trim() !== rec.client_email) stats.emailLower++;
    if (ce.invalid) issues.push({ field: 'client_email', type: 'invalid', text: `"${ce.invalid}" is not a valid email address` });
    if (ce.placeholder) notes.push({ type: 'warn', field: 'client_email', text: 'Looks like a placeholder email' });
    // date
    const rawDate = get('renewal_date');
    if (!isBlank(rawDate)) {
      const pd = parseDate(rawDate, dayFirst);
      if (pd) {
        rec.renewal_date = pd.iso;
        if (typeof rawDate === 'string' && rawDate.trim() !== pd.iso) stats.datesConverted++;
        if (pd.ambiguous && !dayFirstCertain) { stats.ambiguousDates++; notes.push({ type: 'warn', field: 'renewal_date', text: `${rawDate} read as ${dayFirst ? 'day/month' : 'month/day'}` }); }
        if (pd.monthOnly) notes.push({ type: 'warn', field: 'renewal_date', text: 'Only a month was given — month end used' });
      } else issues.push({ field: 'renewal_date', type: 'invalid', text: `"${rawDate}" is not a recognisable date` });
    }
    // money & numbers
    for (const f of MONEY) {
      const raw = get(f);
      if (isBlank(raw)) { rec[f] = null; continue; }
      const m = parseMoney(raw);
      if (m === null) { issues.push({ field: f, type: 'invalid', text: `"${raw}" is not a valid amount` }); rec[f] = null; }
      else { rec[f] = m; if (typeof raw === 'string' && !/^\d+(\.\d+)?$/.test(raw.trim())) stats.moneyCleaned++; }
    }
    const q = parseInteger(get('quantity')); rec.quantity = q && q > 0 ? q : null;
    const ph = get('contact_number');
    rec.contact_number = parsePhone(ph) || '';
    if (!isBlank(ph) && !rec.contact_number) notes.push({ type: 'warn', field: 'contact_number', text: `"${ph}" is not a valid phone number` });
    else if (!isBlank(ph) && String(ph).trim() !== rec.contact_number) stats.phoneCleaned++;
    const plan = parsePlan(get('plan_period'));
    rec.plan_period = plan?.plan_period || null; rec.plan_duration = plan?.plan_duration || 1;
    rec.renewal_confirmation = parseConfirmation(get('renewal_confirmation'));
    if (!isBlank(get('renewal_confirmation')) && !rec.renewal_confirmation) notes.push({ type: 'warn', field: 'renewal_confirmation', text: `Status "${get('renewal_confirmation')}" not recognised — set to pending` });

    // tenant-defined attributes
    rec.custom = {};
    for (const [key, def] of customByKey) {
      const raw = get(key);
      if (isBlank(raw)) continue;
      if (def.type === 'number') { const n = parseMoney(raw); if (n === null) notes.push({ type: 'warn', field: key, text: `${def.label}: "${raw}" is not a number` }); else rec.custom[def.key] = n; }
      else if (def.type === 'date') { const pd = parseDate(raw, dayFirst); if (!pd) notes.push({ type: 'warn', field: key, text: `${def.label}: "${raw}" is not a date` }); else rec.custom[def.key] = pd.iso; }
      else if (def.type === 'boolean') rec.custom[def.key] = /^(y|yes|true|1|on)$/i.test(String(raw).trim());
      else if (def.type === 'email') { const e = parseEmails(raw).emails[0]; if (e) rec.custom[def.key] = e; else notes.push({ type: 'warn', field: key, text: `${def.label}: "${raw}" is not an email` }); }
      else rec.custom[def.key] = cleanText(raw);
    }

    // defaults chosen by the user for fields missing from the file
    for (const [f, dv] of Object.entries(options.defaults || {})) {
      if (isBlank(dv) || FIELD_BY_KEY[f] === undefined) continue;
      const blank = rec[f] === '' || rec[f] === null || rec[f] === undefined;
      if (blank) {
        if (MONEY.includes(f)) rec[f] = parseMoney(dv);
        else if (f === 'renewal_date') rec[f] = parseDate(dv, true)?.iso || null;
        else if (f === 'client_email') rec[f] = parseEmails(dv).emails[0] || '';
        else if (f === 'plan_period') rec[f] = parsePlan(dv)?.plan_period || null;
        else rec[f] = cleanText(dv);
        if (rec[f] !== '' && rec[f] !== null) { stats.defaulted++; filled.push({ field: f, how: 'default' }); }
      }
    }
    const nc = normName(rec.client_name);
    // smart fill from the same client elsewhere in the file or in the database
    const smartFilled = [];
    if (options.smartFill === true && nc) {
      const fromFile = fileSeen.get(nc)?.[0]?.rec, fromDb = clientFill.get(nc);
      for (const f of ['client_email', 'contact_number', 'owner', 'sales_email']) {
        if (!rec[f]) {
          const v = fromFile?.[f] || fromDb?.[f];
          if (v) { rec[f] = v; smartFilled.push(f); stats.smartFilled++; filled.push({ field: f, how: fromFile?.[f] ? 'same client in file' : 'existing client record' }); }
        }
      }
    }
    if (!rec.owner) rec.owner = ctx.userName || 'Admin';
    // infer contract value
    if ((rec.value === null || rec.value === undefined) && rec.sales_cost) { rec.value = Math.round(rec.sales_cost * (rec.quantity || 1) * 100) / 100; stats.valueInferred++; filled.push({ field: 'value', how: 'sales cost × quantity' }); }
    if (rec.value === null || rec.value === undefined) rec.value = 0;

    // no Service column? the product name is the service
    if (!rec.service && rec.product && colOf.service === undefined) { rec.service = rec.product; filled.push({ field: 'service', how: 'product name' }); }
    // service -> category
    let category = null, rawService = rec.service;
    if (rec.service) {
      const hit = catByName.get(normName(rec.service) || flat(rec.service)) || serviceMap[flat(rec.service)] && (ctx.categories || []).find(c => c.id === serviceMap[flat(rec.service)]);
      if (hit) { category = hit; rec.service = hit.name; stats.serviceMatched++; }
      else {
        let bestC = null, bestS = 0;
        for (const [k, c] of catByName) { const s = similarity(normName(rec.service), k); if (s > bestS) { bestS = s; bestC = c; } }
        if (bestC && bestS >= 0.86) { category = bestC; rec.service = bestC.name; stats.serviceMatched++; notes.push({ type: 'fixed', field: 'service', text: `"${rawService}" matched to service "${bestC.name}"` }); }
        else if (serviceMap[flat(rec.service)] === '__new__') category = { id: null, name: rec.service, isNew: true };
      }
    } else if (options.categoryId) {
      const c = (ctx.categories || []).find(x => x.id === +options.categoryId);
      if (c) { category = c; rec.service = c.name; filled.push({ field: 'service', how: 'default service' }); }
    }

    // required fields
    const missing = [];
    for (const f of required) {
      const v = f.startsWith('custom:') ? rec.custom[f.slice(7)] : rec[f];
      if (v === '' || v === null || v === undefined) missing.push(f);
    }
    if (rec.service && !category) missing.push('__service_unresolved');

    // anomalies on this row
    if (rec.renewal_date) {
      const d = dayNum(rec.renewal_date) - dayNum(today);
      if (d < 0) notes.push({ type: 'warn', field: 'renewal_date', text: `Date is ${-d} day(s) in the past — will be marked Expired` });
      else if (d > 365 * 5) notes.push({ type: 'warn', field: 'renewal_date', text: 'Date is more than 5 years away — check the year' });
      rec._days = d;
    }
    if (rec.value < 0) issues.push({ field: 'value', type: 'invalid', text: 'Negative contract value' });
    if (rec.sales_cost && rec.purchase_cost && rec.sales_cost < rec.purchase_cost) notes.push({ type: 'warn', field: 'sales_cost', text: 'Sales cost is lower than purchase cost (negative margin)' });
    if (rec.value === 0 && mappedFields.includes('value')) notes.push({ type: 'warn', field: 'value', text: 'Contract value is zero' });
    for (const f of TEXT.concat(['client_email'])) if (rec[f] && String(rec[f]).length > (f === 'reference_id' ? 100 : 255)) issues.push({ field: f, type: 'invalid', text: `${FIELD_BY_KEY[f]?.label || f} is too long` });
    if (rec.value) values.push(rec.value);

    const blocking = missing.filter(m => m !== '__service_unresolved');
    const row = { row: rn, rec, issues, notes, filled, missing, category, rawService, status: 'ready', dup: null };
    if (blocking.length || issues.some(i => i.type === 'invalid' && required.includes(i.field)) || issues.some(i => ['value', 'renewal_date'].includes(i.field))) row.status = 'incomplete';
    else if (missing.includes('__service_unresolved')) row.status = 'needs_service';

    // duplicates --------------------------------------------------------
    if (nc && rec.service) {
      const svc = flat(rec.service + (rec.product ? '' : ''));
      const prod = flat(rec.product);
      let best = null;
      const consider = (cand, kind) => {
        const candSvc = flat(cand.service), candProd = flat(cand.product);
        const nameSim = cand._n === nc ? 1 : similarity(nc, cand._n);
        const svcSim = Math.max(similarity(svc, candSvc), prod && candProd ? similarity(prod, candProd) : 0, svc === candSvc ? 1 : 0);
        const dd = rec.renewal_date && cand.renewal_date ? Math.abs(dayNum(rec.renewal_date) - dayNum(cand.renewal_date)) : 999;
        let conf = 0, reason = '';
        const ids = ['reference_id', 'invoice_number', 'quotation_number'].find(k => flat(rec[k]).length >= 4 && flat(rec[k]) === flat(cand[k]));
        if (ids && nameSim >= 0.6) { conf = 0.97; reason = `Same ${FIELD_BY_KEY[ids].label} (${rec[ids]})`; }
        else if (nameSim === 1 && svcSim >= 0.9 && dd === 0) { conf = 0.99; reason = 'Same client, service and renewal date'; }
        else if (nameSim >= 0.88 && svcSim >= 0.8 && dd <= 45) { conf = 0.8 + (nameSim === 1 ? 0.05 : 0) + (dd <= 7 ? 0.05 : 0); reason = nameSim === 1 ? `Same client and service, dates ${dd} day(s) apart` : `Very similar client name ("${cand.client_name}") and service, dates ${dd} day(s) apart`; }
        else if (rec.client_email && rec.client_email === (cand.client_email || '').toLowerCase() && svcSim >= 0.8 && dd <= 45) { conf = 0.7; reason = 'Same email and service, dates close together'; }
        if (conf > (best?.confidence || 0)) best = { kind, confidence: Math.round(conf * 100) / 100, reason, cand, dd };
      };
      const pool = new Set([...(exByClient.get(nc) || []), ...(exByPrefix.get(nc.slice(0, 4)) || [])]);
      for (const k of ['reference_id', 'invoice_number', 'quotation_number']) { const v = flat(rec[k]); if (v.length >= 4) for (const e of exById.get(v) || []) pool.add(e); }
      for (const cand of pool) consider(cand, 'existing');
      const filePool = new Set([...(fileSeen.get(nc) || []), ...[...fileSeen.entries()].filter(([k]) => k.slice(0, 4) === nc.slice(0, 4) && k !== nc).flatMap(([, v]) => v)]);
      for (const k of ['reference_id', 'invoice_number', 'quotation_number']) { const v = flat(rec[k]); if (v.length >= 4) for (const e of fileIds.get(v) || []) filePool.add(e); }
      for (const prev of filePool) consider({ ...prev.rec, _n: normName(prev.rec.client_name), _fileRow: prev.row, id: null }, 'file');
      if (best) {
        const c = best.cand;
        const inScope = best.kind === 'file' || !ctx.scopeDepartmentId || c.department_id === ctx.scopeDepartmentId;
        const diffs = [];
        for (const f of ['value', 'renewal_date', 'client_email', 'owner', 'contact_number']) {
          const a = rec[f], b = f === 'renewal_date' ? (c.renewal_date ? new Date(c.renewal_date).toISOString().slice(0, 10) : '') : c[f];
          if (a !== '' && a !== null && a !== undefined && String(a) !== String(b ?? '') && !(f === 'value' && +a === +b)) diffs.push({ field: f, label: FIELD_BY_KEY[f].label, incoming: a, current: b ?? '' });
        }
        row.dup = {
          kind: best.kind, confidence: best.confidence, level: best.confidence >= 0.95 ? 'exact' : best.confidence >= 0.8 ? 'likely' : 'possible', reason: best.reason,
          matchId: inScope && best.kind === 'existing' ? c.id : null, matchUniqueId: inScope && best.kind === 'existing' ? c.unique_id : null,
          matchLabel: inScope ? (best.kind === 'file' ? `Row ${c._fileRow} in this file` : `${c.unique_id} · ${c.client_name} · ${c.service}`) : 'A record in another department',
          differences: inScope ? diffs : [], canUpdate: inScope && best.kind === 'existing',
        };
        if (row.status === 'ready' || row.status === 'needs_service') row.status = row.status === 'needs_service' ? 'needs_service' : 'duplicate';
        // a duplicate must be kept exactly as it is in the file: undo any borrowed values
        for (const f of smartFilled) { rec[f] = f === 'owner' ? (ctx.userName || 'Admin') : ''; stats.smartFilled--; }
        row.filled = row.filled.filter(x => !smartFilled.includes(x.field) || x.how === 'default');
      }
    }
    // register for in-file matching (even duplicates, so a 3rd copy is also caught)
    const reg = { row: rn, rec };
    (fileSeen.get(nc) || fileSeen.set(nc, []).get(nc)).push(reg);
    for (const k of ['reference_id', 'invoice_number', 'quotation_number']) { const v = flat(rec[k]); if (v.length >= 4) (fileIds.get(v) || fileIds.set(v, []).get(v)).push(reg); }

    const dec = (options.dupDecisions || {})[rn];
    row.decision = row.dup ? (dec || options.defaultDupAction || 'skip') : null;
    if ((options.skipRows || []).includes(rn)) row.status = 'skipped';
    rows.push(row);
  }

  // second pass: value outliers
  const med = median(values.filter(v => v > 0));
  if (med > 0) for (const r of rows) if (r.rec.value > med * 25 && r.rec.value > 100000) r.notes.push({ type: 'warn', field: 'value', text: `Value is unusually large vs. the file's typical ${Math.round(med).toLocaleString('en-IN')}` });

  // quality score
  let scoreSum = 0;
  for (const r of rows) {
    let s = 100;
    s -= r.missing.filter(m => m !== '__service_unresolved').length * 22 + r.issues.length * 12 + r.notes.filter(n => n.type === 'warn').length * 4 + (r.missing.includes('__service_unresolved') ? 10 : 0);
    if (r.status === 'duplicate') s -= 8;
    r.quality = Math.max(0, Math.min(100, s)); scoreSum += r.quality;
  }
  const quality = rows.length ? Math.round(scoreSum / rows.length) : 0;

  // missing-detail summary used by the popup
  const colMissing = required.filter(f => colOf[f] === undefined && !(f === 'service' && colOf.product !== undefined));
  const recommended = ['client_email', 'value', 'contact_number', 'owner', 'plan_period', 'quantity'].filter(f => colOf[f] === undefined && !required.includes(f));
  const missingByField = {};
  for (const r of rows) for (const m of r.missing) (missingByField[m] ||= []).push(r.row);
  const fieldSummary = {};
  for (const f of new Set([...required, ...Object.keys(missingByField)])) if (f !== '__service_unresolved') fieldSummary[f] = { label: FIELD_BY_KEY[f]?.label || customByKey.get(f)?.label || f, count: (missingByField[f] || []).length, required: required.includes(f), columnMissing: colOf[f] === undefined };
  const unresolvedServices = {};
  for (const r of rows) if (r.missing.includes('__service_unresolved')) unresolvedServices[r.rawService] = (unresolvedServices[r.rawService] || 0) + 1;

  const count = (s) => rows.filter(r => r.status === s).length;
  const dupRows = rows.filter(r => r.dup);
  const importable = rows.filter(r => ['ready', 'needs_service'].includes(r.status) || (r.status === 'duplicate' && ['create', 'update'].includes(r.decision)));
  const live = rows.filter(r => r.status === 'ready' || (r.status === 'duplicate' && r.decision === 'create'));
  const dueSoon = live.filter(r => r.rec._days >= 0 && r.rec._days <= 30);
  const pastDue = live.filter(r => r.rec._days < 0);
  const totalValue = live.reduce((a, r) => a + (r.rec.value || 0), 0);
  const dueSoonValue = dueSoon.reduce((a, r) => a + (r.rec.value || 0), 0);

  const insights = [];
  if (dupRows.length) insights.push({ level: 'warn', text: `${dupRows.length} possible duplicate${dupRows.length === 1 ? '' : 's'} found (${dupRows.filter(r => r.dup.kind === 'file').length} inside the file, ${dupRows.filter(r => r.dup.kind === 'existing').length} already in RMT).` });
  if (pastDue.length) insights.push({ level: 'warn', text: `${pastDue.length} renewal${pastDue.length === 1 ? ' has' : 's have'} a past date and will be marked Expired.` });
  if (dueSoon.length) insights.push({ level: 'info', text: `${dueSoon.length} renewal${dueSoon.length === 1 ? ' is' : 's are'} due within 30 days${dueSoonValue ? ` — ${Math.round(dueSoonValue).toLocaleString('en-IN')} at stake` : ''}. Start with these.` });
  if (stats.ambiguousDates) insights.push({ level: 'warn', text: `${stats.ambiguousDates} date${stats.ambiguousDates === 1 ? ' is' : 's are'} ambiguous (e.g. 03/04/2026); read as ${dayFirst ? 'day/month' : 'month/day'}. Change this if wrong.` });
  if (stats.smartFilled) insights.push({ level: 'good', text: `${stats.smartFilled} blank detail${stats.smartFilled === 1 ? ' was' : 's were'} filled from the same client elsewhere in your data.` });
  if (stats.domainFixed) insights.push({ level: 'good', text: `${stats.domainFixed} email address${stats.domainFixed === 1 ? '' : 'es'} had a domain typo (e.g. gmial.com) and ${stats.domainFixed === 1 ? 'was' : 'were'} corrected.` });
  if (stats.valueInferred) insights.push({ level: 'good', text: `Contract value was calculated for ${stats.valueInferred} row${stats.valueInferred === 1 ? '' : 's'} from sales cost × quantity.` });
  const zero = rows.filter(r => r.rec.value === 0 && r.status !== 'incomplete').length;
  if (zero && mappedFields.includes('value')) insights.push({ level: 'warn', text: `${zero} row${zero === 1 ? ' has' : 's have'} a zero contract value.` });
  if (!mappedFields.includes('value')) insights.push({ level: 'warn', text: 'No value column found — revenue reports will show zero for these renewals.' });

  return {
    mappedFields, dayFirst, dayFirstCertain, required, quality,
    totals: { rows: rows.length, ready: count('ready'), incomplete: count('incomplete'), duplicates: count('duplicate'), needsService: count('needs_service'), skipped: count('skipped'), willImport: importable.filter(r => r.status !== 'skipped').length },
    colMissing: colMissing.map(f => ({ field: f, label: FIELD_BY_KEY[f]?.label || customByKey.get(f)?.label || f, required: true })),
    recommendedMissing: recommended.map(f => ({ field: f, label: FIELD_BY_KEY[f].label })),
    fieldSummary, unresolvedServices,
    value: { total: Math.round(totalValue), dueSoon: dueSoon.length, dueSoonValue: Math.round(dueSoonValue), expired: pastDue.length },
    stats, insights, rows,
  };
}

export { TEXT, MONEY };
