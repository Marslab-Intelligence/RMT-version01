import { Router } from 'express';
import express from 'express';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { parseFile, SUPPORTED } from '../services/smartImport/parser.js';
import { locateTable, mapColumns, signatureOf } from '../services/smartImport/mapper.js';
import { buildPreview } from '../services/smartImport/build.js';
import { FIELDS, FIELD_BY_KEY, normHeader } from '../services/smartImport/fields.js';
import { computeRenewalFinancials, normalizePlanPeriod } from '../utils/financials.js';
import { getNextRenewalIdsBatch } from '../utils/idGenerator.js';
import { assertWithinPlan, recalculateUsage } from '../services/planService.js';
import { broadcastEvent } from '../services/realtime.js';
import { intelligenceCache } from '../services/intelligence/intelligenceCache.js';
import { scheduleRecompute } from '../services/renewalIntel/service.js';
import { getLearnedMappings, saveLearnedMappings } from '../services/smartImport/learnedMemory.js';
import { classifyRemiSheet, remiApproval, remiUploadError } from '../services/smartImport/remiDocument.js';

const router = Router();
const MAX_BYTES = 30 * 1024 * 1024;
const SESSION_TTL = 45 * 60 * 1000;
const sessions = new Map();
setInterval(() => { const now = Date.now(); for (const [k, s] of sessions) if (now - s.touched > SESSION_TTL) sessions.delete(k); }, 5 * 60 * 1000).unref();

const roles = requireRole('super_admin', 'dept_admin', 'user');
const documentRoles = requireRole('super_admin', 'dept_admin', 'user', 'ceo');
const canImportRemiDocument = req => ['super_admin', 'dept_admin'].includes(req.user.role);
const tenantOf = (req) => req.user?.tenantId || req.tenant?.id;
const slugify = (s) => String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function getSession(req, res) {
  const s = sessions.get(req.params.id);
  if (!s || s.tenantId !== tenantOf(req) || s.userId !== req.user.id) { res.status(404).json({ error: 'This import session expired. Please upload the file again.' }); return null; }
  if (s.renewalSheets && !canImportRemiDocument(req)) { res.status(403).json({ error: 'A workspace or department admin can approve Remi document imports.' }); return null; }
  s.touched = Date.now();
  return s;
}

async function savedTemplate(tenantId, signature) {
  const { rows } = await db.query('SELECT mapping FROM import_mapping_templates WHERE tenant_id = $1 AND signature = $2', [tenantId, signature]);
  return rows[0]?.mapping || null;
}

async function customFieldDefs(connection = db) {
  const { rows } = await connection.query("SELECT key, label, type, options, required FROM custom_field_defs WHERE entity = 'renewal' AND active ORDER BY position, id");
  return rows;
}

async function analyseSheet(s, sheetIndex, tenantId) {
  const sheet = s.sheets[sheetIndex];
  const table = locateTable(sheet.rows);
  const defs = await customFieldDefs();
  s.customDefs = defs;
  const extra = defs.map(d => ({ key: `custom:${d.key}`, label: d.label, type: d.type === 'number' ? 'int' : d.type === 'date' ? 'date' : 'text', syn: [d.label, d.key.replace(/_/g, ' ')] }));
  const learnedMappings = await getLearnedMappings(tenantId);
  const columns = mapColumns(table.headers, table.data, extra, learnedMappings);
  const signature = signatureOf(table.headers);
  const remembered = await savedTemplate(tenantId, signature);
  if (remembered) {
    const taken = new Set();
    for (const c of columns) { const f = remembered[normHeader(c.header)]; if (f && (FIELD_BY_KEY[f] || extra.some(e => e.key === f)) && !taken.has(f)) { c.field = f; c.confidence = 100; c.by = 'remembered'; taken.add(f); } }
  }
  s.sheetIndex = sheetIndex; s.table = table; s.signature = signature;
  return { sheetIndex, sheetName: sheet.name, bestEffort: !!sheet.best_effort, headerRow: table.headerRowIndex + 1, transposed: table.transposed, rowCount: table.data.length, columns, remembered: !!remembered, preview: [table.headers, ...table.data.slice(0, 6).map(r => r.cells)].map(r => r.map(c => String(c ?? '').slice(0, 40))) };
}

async function loadContext(req, departmentId, connection = db, fromRemi = false) {
  const tenantId = tenantOf(req);
  const deptId = (req.user.role === 'super_admin') ? (departmentId ? parseInt(departmentId, 10) : null) : req.user.departmentId;
  const categories = deptId ? (await connection.query('SELECT id, name FROM categories WHERE department_id = $1 AND is_active = TRUE ORDER BY name', [deptId])).rows : [];
  const scopeMatches = fromRemi && req.user.role !== 'super_admin';
  const { rows: existing } = await connection.query(
    `SELECT id, unique_id, client_name, service, product, renewal_date, client_email, sales_email, owner, contact_number, reference_id, invoice_number, quotation_number, value, department_id
       FROM renewals WHERE is_deleted = false ${scopeMatches ? 'AND department_id = $1' : ''} ORDER BY id`, scopeMatches ? [deptId] : []);
  return { tenantId, deptId, categories, existing, customFields: await customFieldDefs(connection), requiredFields: req.tenant?.required_renewal_fields, userName: req.user.fullName, scopeDepartmentId: req.user.role === 'super_admin' ? null : req.user.departmentId, today: new Date().toISOString().slice(0, 10) };
}

function slimRow(r) {
  const { rec } = r;
  return {
    row: r.row, status: r.status, quality: r.quality, decision: r.decision,
    rec: { client_name: rec.client_name, service: rec.service, renewal_date: rec.renewal_date, value: rec.value, client_email: rec.client_email, owner: rec.owner, contact_number: rec.contact_number, product: rec.product, reference_id: rec.reference_id, sales_email: rec.sales_email, vendor: rec.vendor, quantity: rec.quantity, plan_period: rec.plan_period },
    missing: r.missing, issues: r.issues, notes: r.notes.slice(0, 4), filled: r.filled, dup: r.dup, rawService: r.rawService,
  };
}

function summarise(result) {
  const attention = result.rows.filter(r => r.status !== 'ready' || r.notes.length);
  return {
    mappedFields: result.mappedFields, dayFirst: result.dayFirst, dayFirstCertain: result.dayFirstCertain, required: result.required, quality: result.quality,
    totals: result.totals, colMissing: result.colMissing, recommendedMissing: result.recommendedMissing, fieldSummary: result.fieldSummary,
    unresolvedServices: result.unresolvedServices, value: result.value, stats: result.stats, insights: result.insights,
    rows: attention.slice(0, 1500).map(slimRow), attentionTotal: attention.length,
    sample: result.rows.filter(r => r.status === 'ready').slice(0, 8).map(slimRow),
  };
}

// ── Upload + scan ──────────────────────────────────────────────────────────
async function analyze(req, res, fromRemi = false) {
  try {
    const tenantId = tenantOf(req);
    if (fromRemi && !tenantId) return res.status(403).json({ error: 'A workspace is required to review a document.' });
    const fileName = decodeURIComponent(req.headers['x-file-name'] || 'upload');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ error: 'No file received.' });
    if (fromRemi) {
      const error = remiUploadError(buf, fileName);
      if (error) return res.status(415).json({ error });
    }
    const parsed = await parseFile(buf, fileName);
    const id = crypto.randomUUID();
    const file = { name: fileName, type: parsed.type, size: buf.length };
    const renewalSheets = fromRemi ? new Set() : null;
    let best = 0, bestScore = -1;
    const classifications = new Set();
    const review = { tableRows: 0, sheets: parsed.sheets.length, columns: new Set() };
    parsed.sheets.forEach((sheet, index) => {
      const table = locateTable(sheet.rows);
      const columns = mapColumns(table.headers, table.data);
      if (fromRemi) {
        const type = classifyRemiSheet(sheet, table, columns);
        classifications.add(type);
        if (table.headers.length > 1) review.tableRows += table.data.length;
        for (const column of columns) if (Object.hasOwn(FIELD_BY_KEY, column.field)) review.columns.add(FIELD_BY_KEY[column.field].label);
        if (type !== 'renewal') return;
        renewalSheets.add(index);
      }
      const score = table.data.length * Math.max(1, columns.filter(column => column.field).length);
      if (score > bestScore) { bestScore = score; best = index; }
    });
    if (fromRemi && (!canImportRemiDocument(req) || !renewalSheets.size)) {
      const identified = [...classifications].filter(type => type !== 'unknown');
      return res.json({
        file,
        reviewOnly: true,
        documentType: identified.length === 1 ? identified[0] : 'unknown',
        review: { ...review, columns: [...review.columns], renewalTables: renewalSheets.size },
      });
    }
    const s = { tenantId, userId: req.user.id, fileName, type: parsed.type, size: buf.length, sheets: parsed.sheets, renewalSheets, touched: Date.now() };
    const analysis = await analyseSheet(s, best, tenantId);
    if (analysis.rowCount > 50000) return res.status(413).json({ error: 'This file has more than 50,000 rows. Please split it and import in parts.' });
    let departments = [];
    if (req.user.role === 'super_admin') departments = (await db.query('SELECT id, name FROM departments WHERE is_active = TRUE ORDER BY name')).rows;
    const deptId = req.user.role === 'super_admin' ? null : req.user.departmentId;
    const categories = deptId ? (await db.query('SELECT id, name FROM categories WHERE department_id = $1 AND is_active = TRUE ORDER BY name', [deptId])).rows : [];
    const mine = [...sessions.entries()].filter(([, value]) => value.tenantId === tenantId && value.userId === req.user.id)
      .sort((a, b) => a[1].touched - b[1].touched);
    while (mine.length >= 5) sessions.delete(mine.shift()[0]);
    sessions.set(id, s);
    res.json({
      importId: id, file, sheets: parsed.sheets.map((sh, i) => ({ index: i, name: sh.name, rows: sh.rows.length }))
        .filter(sheet => !renewalSheets || renewalSheets.has(sheet.index)),
      analysis, departments, categories, deptId, role: req.user.role,
      fields: [...FIELDS.map(f => ({ key: f.key, label: f.label, type: f.type })), ...(s.customDefs || []).map(d => ({ key: `custom:${d.key}`, label: `${d.label} (custom)`, type: d.type }))],
    });
  } catch (err) {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'File is too large (limit 30 MB).' });
    if (err.code === 'LEGACY_XLS' || err.code === 'IMAGE') return res.status(415).json({ error: err.message });
    console.error('[SmartImport analyze]', err);
    const message = fromRemi
      ? 'Could not read this file. For scanned PDFs, upload a text-based PDF or its source spreadsheet.'
      : `Could not read this file: ${err.message}`;
    res.status(422).json({ error: message });
  }
}

const rawUpload = express.raw({ type: () => true, limit: MAX_BYTES });
router.post('/analyze', authenticateToken, roles, rawUpload, (req, res) => analyze(req, res));
router.post('/remi/analyze', authenticateToken, documentRoles, rawUpload, (req, res) => analyze(req, res, true));

router.post('/:id/sheet', authenticateToken, roles, async (req, res) => {
  const s = getSession(req, res); if (!s) return;
  const idx = parseInt(req.body.sheetIndex, 10);
  if (!(idx >= 0 && idx < s.sheets.length)) return res.status(400).json({ error: 'Unknown sheet.' });
  if (s.committing || s.switchingSheet) return res.status(409).json({ error: 'The import is busy. Try again in a moment.' });
  if (s.renewalSheets && !s.renewalSheets.has(idx)) return res.status(422).json({ error: 'This sheet is not eligible for renewal import.' });
  s.switchingSheet = true;
  try {
    res.json({ analysis: await analyseSheet(s, idx, s.tenantId) });
  } catch (err) {
    console.error('[SmartImport sheet]', err);
    res.status(500).json({ error: 'Could not read that sheet.' });
  } finally {
    s.switchingSheet = false;
  }
});

router.post('/:id/departments/:deptId/services', authenticateToken, roles, async (req, res) => {
  const s = getSession(req, res); if (!s) return;
  const deptId = req.user.role === 'super_admin' ? parseInt(req.params.deptId, 10) : req.user.departmentId;
  const { rows } = await db.query('SELECT id, name FROM categories WHERE department_id = $1 AND is_active = TRUE ORDER BY name', [deptId]);
  res.json({ categories: rows });
});

// ── Preview: mapping + options -> clean records, problems, duplicates, insights ─
router.post('/:id/preview', authenticateToken, roles, async (req, res) => {
  const s = getSession(req, res); if (!s) return;
  try {
    const { mapping = {}, options = {} } = req.body;
    const ctx = await loadContext(req, options.departmentId, db, !!s.renewalSheets);
    const result = buildPreview({ data: s.table.data, mapping, options, ctx });
    const needsDateOrder = !!s.renewalSheets && result.stats.ambiguousDates > 0;
    const approval = s.renewalSheets && ctx.deptId && !needsDateOrder && result.totals.willImport
      ? remiApproval(req.params.id, s.sheetIndex, ctx, mapping, options, result)
      : undefined;
    res.json({ ...summarise(result), departmentId: ctx.deptId, categories: ctx.categories, approval, needsDateOrder });
  } catch (err) {
    console.error('[SmartImport preview]', err);
    res.status(500).json({ error: process.env.NODE_ENV !== 'production' ? err.message : 'Could not prepare the import preview.' });
  }
});

// ── Commit ─────────────────────────────────────────────────────────────────
const getFlags = (iso) => {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const d = new Date(iso); d.setHours(0, 0, 0, 0);
  const left = Math.ceil((d - t) / 86400000);
  return { day_30_sent: left < 30 ? 'Yes' : 'No', day_20_sent: left < 20 ? 'Yes' : 'No', day_15_sent: left < 15 ? 'Yes' : 'No', day_10_sent: left < 10 ? 'Yes' : 'No', day_5_sent: left < 5 ? 'Yes' : 'No', day_3_sent: left < 3 ? 'Yes' : 'No', day_0_sent: left < 0 ? 'Yes' : 'No', sales_15_sent: left < 15 ? 'Yes' : 'No', sales_5_sent: left < 5 ? 'Yes' : 'No', sales_3_sent: left < 3 ? 'Yes' : 'No', left };
};

router.post('/:id/commit', authenticateToken, roles, async (req, res) => {
  const s = getSession(req, res); if (!s) return;
  if (s.committing || s.switchingSheet) return res.status(409).json({ error: 'The import is busy. Try again in a moment.' });
  if (s.renewalSheets && typeof req.body?.approval !== 'string') return res.status(409).json({ error: 'Review and approve the renewal preview before importing.' });
  s.committing = true;
  let client;
  let inTransaction = false;
  try {
    const { mapping = {}, options = {}, rememberMapping = true, approval } = req.body;
    client = await db.connect();
    await client.query('BEGIN');
    inTransaction = true;
    // Serialize Smart Import writes in the workspace before checking for duplicates again.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`smart-import:${s.tenantId}`]);
    const ctx = await loadContext(req, options.departmentId, client, !!s.renewalSheets);
    if (!ctx.deptId) return res.status(400).json({ error: 'Choose the department these renewals belong to.' });
    const { rows: dept } = await client.query('SELECT id FROM departments WHERE id = $1 AND is_active = TRUE', [ctx.deptId]);
    if (!dept.length) return res.status(400).json({ error: 'That department is not available.' });
    const result = buildPreview({ data: s.table.data, mapping, options, ctx });
    if (s.renewalSheets && (result.stats.ambiguousDates || !result.totals.willImport || approval !== remiApproval(req.params.id, s.sheetIndex, ctx, mapping, options, result))) {
      return res.status(409).json({ error: 'The renewal preview has changed or has no rows ready. Prepare a fresh preview before importing.' });
    }

    const toInsert = [], toUpdate = [];
    let skippedDup = 0, heldBack = 0, skippedByUser = 0;
    for (const r of result.rows) {
      if (r.status === 'skipped') { skippedByUser++; continue; }
      if (r.status === 'incomplete' || r.status === 'needs_service') { heldBack++; continue; }
      if (r.status === 'duplicate') {
        if (r.decision === 'create') toInsert.push(r);
        else if (r.decision === 'update' && r.dup.canUpdate) toUpdate.push(r);
        else skippedDup++;
        continue;
      }
      toInsert.push(r);
    }

    const tenantId = ctx.tenantId;
    const batchId = crypto.randomUUID();
    try { await assertWithinPlan(client, tenantId, 'renewal', toInsert.length); }
    catch (e) {
      if (e.code === 'PLAN_LIMIT') return res.status(402).json({ code: 'PLAN_LIMIT', message: `Importing ${toInsert.length} renewals would exceed your plan limit of ${e.limit} active renewals (${e.used} used).`, upgradeUrl: '/billing' });
      throw e;
    }

    // create any brand-new services first
    const newCats = new Map();
    for (const r of toInsert) if (r.category?.isNew) newCats.set(r.category.name.toLowerCase(), r.category.name);
    const catId = new Map(ctx.categories.map(c => [c.name.toLowerCase(), c.id]));
    let servicesCreated = 0;
    for (const [k, name] of newCats) {
      const slug = slugify(name) || `service-${Date.now()}`;
      const { rows } = await client.query(
        `INSERT INTO categories (department_id, name, slug, created_by, active, is_active, tenant_id) VALUES ($1,$2,$3,$4,TRUE,TRUE,$5)
         ON CONFLICT (department_id, slug) DO UPDATE SET name = categories.name RETURNING id`, [ctx.deptId, name, slug, req.user.id, tenantId]);
      catId.set(k, rows[0].id); servicesCreated++;
    }

    const ids = await getNextRenewalIdsBatch(tenantId, toInsert.length, req.tenant?.id_prefix || 'RMT', 4, client);
    const importedIds = [], customRows = [];
    for (let i = 0; i < toInsert.length; i++) {
      const { rec, category } = toInsert[i];
      const cid = category.id || catId.get(category.name.toLowerCase());
      const fl = getFlags(rec.renewal_date);
      const status = rec.renewal_confirmation === 'service_discontinued' ? '-' : fl.left < 0 ? 'Expired' : fl.left <= 30 ? 'Pending Renewal' : 'Active';
      const confirmation = rec.renewal_confirmation || (fl.left > 30 ? 'renewed' : 'pending');
      const fin = computeRenewalFinancials({ quantity: rec.quantity, purchase_cost: rec.purchase_cost, sales_cost: rec.sales_cost });
      const { rows } = await client.query(`
        INSERT INTO renewals (
          unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email, contact_number, reference_id,
          invoice_number, status, renewal_confirmation, locked, created_by, plan_period, plan_duration, product, vendor, description, entity,
          quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit,
          day_30_sent, day_20_sent, day_15_sent, day_10_sent, day_5_sent, day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, sales_3_sent,
          quotation_number, department_id, category_id, tenant_id, import_batch_id, client_address
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,1,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42)
        RETURNING id`, [
        ids[i], rec.client_name, category.name, status === '-' ? null : rec.renewal_date, status === '-' ? 0 : rec.value, rec.owner, rec.client_email, (rec.sales_email || '').toLowerCase(), rec.contact_number || '', rec.reference_id || '',
        rec.invoice_number || '', status, confirmation, req.user.id, normalizePlanPeriod(rec.plan_period), rec.plan_duration || 1, rec.product || '', rec.vendor || '', rec.description || '', (rec.entity || '').toUpperCase(),
        fin.quantity, fin.purchase_cost, fin.total_purchase_cost, fin.sales_cost, fin.total_sales_cost, fin.profit,
        fl.day_30_sent, fl.day_20_sent, fl.day_15_sent, fl.day_10_sent, fl.day_5_sent, fl.day_3_sent, fl.day_0_sent, fl.sales_15_sent, fl.sales_5_sent, fl.sales_3_sent,
        rec.quotation_number || '', ctx.deptId, cid, tenantId, batchId, rec.client_address || null]);
      importedIds.push(rows[0].id);
      if (rec.custom && Object.keys(rec.custom).length) customRows.push({ uid: ids[i], data: rec.custom });
    }

    if (customRows.length) {
      const { validateCustom } = await import('../services/domain/service.js');
      const defs = ctx.customFields.map(d => ({ ...d, active: true }));
      const good = customRows.map(c => ({ uid: c.uid, data: validateCustom(defs, c.data).clean })).filter(c => Object.keys(c.data).length);
      if (good.length) await client.query(`INSERT INTO renewal_ext (tenant_id, unique_id, data) SELECT $1, x.uid, x.d::jsonb FROM unnest($2::text[], $3::text[]) AS x(uid, d)
        ON CONFLICT (tenant_id, unique_id) DO UPDATE SET data = renewal_ext.data || EXCLUDED.data, updated_at = NOW()`, [tenantId, good.map(c => c.uid), good.map(c => JSON.stringify(c.data))]);
    }

    // updates to existing records (only fields the file actually carries; history is recorded)
    let updated = 0;
    const UPD = ['value', 'renewal_date', 'owner', 'client_email', 'sales_email', 'contact_number', 'vendor', 'product', 'description', 'reference_id', 'invoice_number', 'quotation_number', 'entity'];
    for (const r of toUpdate) {
      const { rows: cur } = await client.query('SELECT * FROM renewals WHERE id = $1', [r.dup.matchId]);
      if (!cur.length) continue;
      const sets = [], vals = [], prev = {}, next = {};
      for (const f of UPD) {
        const v = r.rec[f];
        if (v === '' || v === null || v === undefined || (f === 'value' && !+v)) continue;
        const before = cur[0][f] instanceof Date ? cur[0][f].toISOString().slice(0, 10) : cur[0][f];
        if (String(before ?? '') === String(v)) continue;
        vals.push(v); sets.push(`${f} = $${vals.length}`); prev[f] = before; next[f] = v;
      }
      if (!sets.length) { skippedDup++; continue; }
      vals.push(cur[0].id);
      await client.query(`UPDATE renewals SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = $${vals.length}`, vals);
      await client.query(`INSERT INTO renewal_history (renewal_id, action, previous_data, new_data, performed_by) VALUES ($1, 'Updated by Smart Import', $2, $3, $4)`, [cur[0].id, JSON.stringify(prev), JSON.stringify(next), req.user.id]);
      updated++;
    }

    const summary = {
      insights: result.insights.slice(0, 8), stats: result.stats, value: result.value, servicesCreated,
      heldBack: result.rows.filter(r => r.status === 'incomplete' || r.status === 'needs_service').map(r => ({ row: r.row, client: r.rec.client_name, reasons: [...r.missing.filter(m => !r.issues.some(i => i.field === m)).map(m => m === '__service_unresolved' ? `Service "${r.rawService}" not matched` : `Missing ${FIELD_BY_KEY[m]?.label || m}`), ...r.issues.map(i => i.text)] })).slice(0, 500),
    };
    await client.query(
      `INSERT INTO import_batches (id, tenant_id, user_id, user_name, file_name, file_type, total_rows, imported, updated, skipped, held_back, quality_score, mapping, summary)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [batchId, tenantId, req.user.id, req.user.fullName || req.user.email || '', s.fileName.slice(0, 500), s.type, result.rows.length, importedIds.length, updated, skippedDup + skippedByUser, heldBack, result.quality, JSON.stringify(mapping), JSON.stringify(summary)]);
    await client.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1, 'smart_import', 'renewals', $2, $3, $4)`,
      [req.user.id, batchId, `Smart Import of "${s.fileName}": ${importedIds.length} added, ${updated} updated, ${skippedDup} duplicates skipped, ${heldBack} held back.`, tenantId]);

    // Self-Learning Schema Memory: Save individual confirmed column mappings
    const mappingPairs = [];
    s.table.headers.forEach((h, c) => {
      if (mapping[c] && h) {
        mappingPairs.push({ rawHeader: h, fieldKey: mapping[c] });
      }
    });
    if (mappingPairs.length) {
      await saveLearnedMappings(tenantId, mappingPairs, client);
    }

    if (rememberMapping && s.signature) {
      const byHeader = {};
      s.table.headers.forEach((h, c) => { if (mapping[c] && h) byHeader[normHeader(h)] = mapping[c]; });
      await client.query(`INSERT INTO import_mapping_templates (tenant_id, signature, name, mapping) VALUES ($1,$2,$3,$4)
        ON CONFLICT (tenant_id, signature) DO UPDATE SET mapping = EXCLUDED.mapping, used_count = import_mapping_templates.used_count + 1, updated_at = CURRENT_TIMESTAMP`,
        [tenantId, s.signature, s.fileName.slice(0, 200), JSON.stringify(byHeader)]);
    }
    await client.query('COMMIT');
    inTransaction = false;
    sessions.delete(req.params.id);
    res.json({ batchId, imported: importedIds.length, updated, skippedDuplicates: skippedDup, skippedByUser, heldBack, servicesCreated, quality: result.quality, heldBackRows: summary.heldBack, value: result.value, insights: result.insights });
    broadcastEvent('renewals_updated', null);
    intelligenceCache.invalidate();
    recalculateUsage(tenantId).catch(e => console.error('[recalculateUsage]', e));
    scheduleRecompute(tenantId);
  } catch (err) {
    console.error('[SmartImport commit]', err);
    if (!res.headersSent) res.status(500).json({ error: process.env.NODE_ENV !== 'production' ? err.message : 'The import failed and nothing was saved.' });
  } finally {
    if (inTransaction) await client.query('ROLLBACK').catch(() => {});
    s.committing = false;
    client?.release();
  }
});

// ── History + undo ─────────────────────────────────────────────────────────
router.get('/history', authenticateToken, roles, async (req, res) => {
  const { rows } = await db.query(
    `SELECT b.id, b.file_name, b.file_type, b.total_rows, b.imported, b.updated, b.skipped, b.held_back, b.quality_score, b.user_name, b.created_at, b.undone_at,
            (SELECT COUNT(*)::int FROM renewals r WHERE r.import_batch_id = b.id AND r.is_deleted = false) AS still_present
       FROM import_batches b WHERE ($1::int IS NULL OR b.user_id = $1) ORDER BY b.created_at DESC LIMIT 25`,
    [req.user.role === 'super_admin' ? null : req.user.id]);
  res.json(rows);
});

router.post('/history/:batchId/undo', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  const client = await db.connect();
  try {
    const { rows: b } = await client.query('SELECT * FROM import_batches WHERE id = $1', [req.params.batchId]);
    if (!b.length) return res.status(404).json({ error: 'Import not found.' });
    if (b[0].undone_at) return res.status(409).json({ error: 'This import was already undone.' });
    if (Date.now() - new Date(b[0].created_at).getTime() > 72 * 3600 * 1000) return res.status(410).json({ error: 'Imports can only be undone within 72 hours.' });
    await client.query('BEGIN');
    // Only remove records nobody has touched since the import
    const { rows: del } = await client.query(
      `DELETE FROM renewals WHERE import_batch_id = $1 AND updated_at <= created_at + INTERVAL '5 seconds' AND (invoice_status IS NULL OR invoice_status = 'Not') RETURNING id`, [req.params.batchId]);
    const { rows: left } = await client.query('SELECT COUNT(*)::int AS n FROM renewals WHERE import_batch_id = $1', [req.params.batchId]);
    await client.query('UPDATE import_batches SET undone_at = CURRENT_TIMESTAMP WHERE id = $1', [req.params.batchId]);
    await client.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1,'smart_import_undo','renewals',$2,$3,$4)`,
      [req.user.id, req.params.batchId, `Undid Smart Import "${b[0].file_name}": ${del.length} removed, ${left[0].n} kept because they were edited.`, tenantOf(req)]);
    await client.query('COMMIT');
    broadcastEvent('renewals_updated', null);
    intelligenceCache.invalidate();
    recalculateUsage(tenantOf(req)).catch(() => {});
    res.json({ removed: del.length, keptBecauseEdited: left[0].n });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[SmartImport undo]', err);
    res.status(500).json({ error: 'Could not undo this import.' });
  } finally { client.release(); }
});

router.get('/template.csv', authenticateToken, roles, (req, res) => {
  const cols = ['Client Name', 'Service', 'Renewal Date', 'Client Email', 'Contract Value', 'Contact Person', 'Phone', 'Product', 'Vendor', 'Quantity', 'Plan Period', 'Reference ID'];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="RMT_Import_Template.csv"');
  res.send(`${cols.join(',')}\nAcme Pvt Ltd,Microsoft 365,31/12/2026,accounts@acme.com,120000,Priya Shah,+91 98765 43210,Business Premium,Microsoft,25,Yearly,PO-1042\n`);
});

router.get('/formats', authenticateToken, roles, (req, res) => res.json({ formats: SUPPORTED, maxMb: 30, maxRows: 50000 }));

export default router;
