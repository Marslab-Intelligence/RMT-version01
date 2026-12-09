import { generate, guardText, MIME, verify } from './exportCore.js';
import { readMarkdownTable } from './remiMarkdownTable.js';
import { remiVisualSchema } from '../../server/services/nlq/visuals.js';

const dashboardMetrics = {
  today: 'Due today', open: 'Open renewals', risk: 'High or critical risk',
  upcoming: 'Due in the next 30 days', lapsed: 'Lapsed or expired', unpaid: 'Unpaid invoices',
  anomalies: 'Open anomalies', approvals: 'Pending approvals',
};
const cleanInline = value => value.replace(/\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`/g, (_, bold, strong, code) => bold ?? strong ?? code);

function dataCell(value, heading) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value == null) return null;
  const plain = cleanInline(String(value));
  const money = /^₹\s*(-?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?)$/.exec(plain);
  if (money) return Number(money[1].replaceAll(',', ''));
  if (/^(?:count|total|value|amount|balance|outstanding|days)\b|\binr\b|₹/i.test(heading)
      && /^-?(?:0|[1-9]\d*|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d+)?$/.test(plain)) {
    const number = Number(plain.replaceAll(',', ''));
    if (Number.isFinite(number)) return number;
  }
  return plain;
}

export function readRemiExportSource(message) {
  if (!message || message.error || message.text === 'Stopped.') return null;
  if (message.artifact) return message.artifact.source;
  const text = typeof message.text === 'string' ? message.text.trim() : '';
  const visual = remiVisualSchema.safeParse(message.visual).data;
  const tables = [];
  let title = 'Remi response';
  let stamp;
  let chart;
  if (visual?.kind === 'daily_dashboard') {
    title = 'Daily renewal snapshot';
    stamp = visual.date.split('/').reverse().join('-');
    const { metrics } = visual;
    const rows = Object.entries(dashboardMetrics).flatMap(([key, label]) => {
      const metric = metrics[key];
      if (metric == null) return [];
      return [typeof metric === 'number' ? [label, metric, null] : [label, metric.count, metric.amount.value]];
    });
    tables.push({ name: 'Snapshot', columns: ['Category', 'Count', 'Amount (INR)'], rows });
    chart = {
      title: 'Open renewal value by risk',
      currency: 'INR',
      entries: [
        { label: 'High or critical risk', value: metrics.risk.amount.value },
        { label: 'Other open renewals', value: Number((metrics.open.amount.value - metrics.risk.amount.value).toFixed(2)) },
      ],
    };
  } else if (visual?.kind === 'metric') {
    title = visual.label;
    tables.push({ name: 'Metric', columns: ['Metric', 'Count', 'Amount (INR)'], rows: [[visual.label, visual.count, visual.amount.value]] });
  }

  if (message.table?.columns?.length && message.table.rows?.length) {
    const { columns, rows } = message.table;
    tables.push({ name: 'Results', columns, rows: rows.map(row => columns.map((col, i) => dataCell(row[i], col))) });
  }

  const notes = [];
  let fenced = false;
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trimStart().startsWith('```')) {
      fenced = !fenced;
      continue;
    }
    const table = fenced ? null : readMarkdownTable(lines, index);
    if (table) {
      const columns = table.columns.map(cleanInline);
      const rows = table.rows.map(row => columns.map((column, col) => dataCell(row[col], column)));
      tables.push({ name: `Table ${tables.length + 1}`, columns, rows });
      index = table.end;
    } else if (line.trim()) {
      notes.push(fenced ? line : cleanInline(line.replace(/^#{1,6}\s+/, '')));
    }
  }

  if (!chart) {
    const table = tables.find(({ columns, rows }) =>
      columns.length >= 2 && /^categor(?:y|ies)$/i.test(columns[0]) && /^count$/i.test(columns[1])
      && rows.length >= 2 && rows.length <= 12
      && rows.every(([label, value]) => typeof label === 'string' && label.length <= 80 && typeof value === 'number' && value >= 0)
    );
    if (table) chart = { title: 'Count by category', entries: table.rows.map(([label, value]) => ({ label, value })) };
  }

  return text || tables.length ? { title, stamp, text, notes, tables, chart } : null;
}

const conversationalIntents = new Set(['greeting', 'smalltalk', 'thanks', 'acknowledgment', 'export_help']);

export function findRemiExportSource(history, request, messageId) {
  if (messageId) {
    const message = history.find(entry => entry.role === 'assistant' && entry.id === messageId);
    const source = readRemiExportSource(message);
    return source ? { source, sourceMessageId: message.exportSourceMessageId || message.id } : null;
  }

  const seen = new Set();
  const textReplies = [];
  const ordered = request.ordinal ? history : [...history].reverse();
  let position = 0;
  for (const message of ordered) {
    if (message.role !== 'assistant' || conversationalIntents.has(message.intent)) continue;
    const sourceMessageId = message.exportSourceMessageId || message.id;
    if (seen.has(sourceMessageId)) continue;
    const source = readRemiExportSource(message);
    if (!source) continue;
    seen.add(sourceMessageId);
    const result = { source, sourceMessageId };
    if (request.sourceKind && !source.tables.length) {
      if (request.sourceKind === 'report' && !request.ordinal) textReplies.push(result);
      continue;
    }
    position += 1;
    if (!request.ordinal || position === request.ordinal) return result;
  }
  return textReplies.length === 1 ? textReplies[0] : null;
}

function primaryTable(source) {
  return source.tables[0] || { columns: ['Response'], rows: source.notes.map(line => [line]) };
}

function exportCsv(source) {
  const { columns, rows } = primaryTable(source);
  const safeCsv = value => /^[\s]*[＝＋－＠]/u.test(value) || /^[\s]+[=+\-@]/.test(value)
    ? `'${value}`
    : guardText(value);
  const cols = columns.map((title, id) => ({
    id, key: String(id), title: safeCsv(title),
    type: rows.some(row => typeof row[id] === 'number') && rows.every(row => row[id] == null || typeof row[id] === 'number') ? 'decimal' : 'text',
    get: row => typeof row[id] === 'string' ? safeCsv(row[id]) : row[id],
  }));
  const file = generate('csv', rows, cols);
  if (!verify('csv', rows, cols, {}, file).ok) throw new Error('CSV verification failed.');
  return file.bytes;
}

async function exportExcel(source) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Remi';
  const toVerify = new Map();
  for (const { name, columns, rows } of source.tables) {
    const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = columns.map((header, index) => {
      const maxLength = rows.reduce((width, row) => Math.max(width, String(row[index] ?? '').length), header.length);
      return { header, width: Math.min(55, Math.max(14, maxLength + 4)) };
    });
    sheet.addRows(rows);
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4D1F53' } };
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: columns.length } };
    sheet.eachRow(row => row.eachCell(cell => {
      if (typeof cell.value === 'number') cell.numFmt = Number.isInteger(cell.value) ? '#,##0' : '#,##0.00######';
    }));
    toVerify.set(name, [columns, ...rows]);
  }
  if (source.notes.length || !source.tables.length) {
    const notes = workbook.addWorksheet(source.tables.length ? 'Notes' : 'Response');
    notes.getColumn(1).width = 100;
    notes.addRow([source.title]).font = { bold: true };
    notes.addRows(source.notes.map(line => [line]));
    notes.getColumn(1).alignment = { wrapText: true, vertical: 'top' };
    toVerify.set(notes.name, [[source.title], ...source.notes.map(line => [line])]);
  }
  const bytes = await workbook.xlsx.writeBuffer();
  const checked = new ExcelJS.Workbook();
  await checked.xlsx.load(bytes);
  const valid = [...toVerify].every(([name, rows]) => {
    const sheet = checked.getWorksheet(name);
    return sheet && rows.every((row, i) => row.every((value, j) => {
      const stored = sheet.getCell(i + 1, j + 1).value;
      return stored === value || (stored == null && value === '');
    }));
  });
  if (!valid || checked.worksheets.length !== workbook.worksheets.length) throw new Error('Workbook verification failed.');
  return bytes;
}

function appendTables(source, markdown) {
  const cell = value => String(value ?? '').replaceAll('|', '\\|').replace(/\r?\n/g, ' ');
  const tables = source.tables.flatMap(({ name, columns, rows }) => {
    const render = row => markdown ? `| ${row.map(cell).join(' | ')} |` : row.map(value => String(value ?? '')).join('\t');
    return [
      markdown ? `## ${name}` : name,
      render(columns),
      ...(markdown ? [render(columns.map(() => '---'))] : []),
      ...rows.map(render),
      '',
    ];
  });
  const text = markdown ? source.text : source.notes.join('\n');
  // Markdown source already includes these tables.
  return [text, '', ...tables].join('\n').trimEnd() + '\n';
}

const files = new WeakMap();

async function generateFile(format, source) {
  let bytes;
  let mime = MIME[format];
  switch (format) {
    case 'xlsx':
      bytes = await exportExcel(source);
      break;
    case 'csv':
      bytes = exportCsv(source);
      break;
    case 'pdf': {
      const { exportRemiPdf } = await import('./remiPdf.js');
      bytes = await exportRemiPdf(source);
      mime = 'application/pdf';
      break;
    }
    case 'json':
      bytes = JSON.stringify({ title: source.title, date: source.stamp, notes: source.notes, tables: source.tables }, null, 2);
      break;
    case 'md':
      bytes = appendTables({ ...source, tables: source.tables.filter(table => !table.name.startsWith('Table ')) }, true);
      mime = 'text/markdown;charset=utf-8';
      break;
    case 'txt':
      bytes = appendTables(source, false);
      mime = 'text/plain;charset=utf-8';
      break;
    default:
      throw new Error('Unsupported export format.');
  }
  const blob = new Blob([bytes], { type: mime });
  if (!blob.size) throw new Error('Empty export.');
  return blob;
}

export async function createRemiArtifact(format, source) {
  const blob = await generateFile(format, source);
  const baseName = source.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'remi-response';
  const name = `${baseName}${source.stamp ? `-${source.stamp}` : ''}.${format}`;
  const artifact = { format, source, name, size: blob.size };
  files.set(artifact, blob);
  return artifact;
}

export async function getRemiArtifactFile(artifact) {
  if (!files.has(artifact)) files.set(artifact, await generateFile(artifact.format, artifact.source));
  return files.get(artifact);
}
