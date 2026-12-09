import { createHmac, randomBytes } from 'node:crypto';
import { extname } from 'node:path';
import { normHeader } from './fields.js';
import { decodeText, detectType } from './parser.js';

const approvalKey = randomBytes(32);
const expectedTypes = { '.csv': 'csv', '.tsv': 'tsv', '.txt': 'csv', '.json': 'json', '.xlsx': 'xlsx', '.docx': 'docx', '.pdf': 'pdf' };

export function remiUploadError(buffer, fileName) {
  const expected = expectedTypes[extname(fileName).toLowerCase()];
  if (!expected) return 'Attach an Excel (.xlsx), CSV, TSV, text, JSON, Word (.docx), or text-based PDF file.';
  if (detectType(buffer, fileName) !== expected) return 'The file content does not match its extension.';
  if (['csv', 'tsv', 'json'].includes(expected) && /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(decodeText(buffer))) {
    return 'The file contains binary data. Please export it as a text file.';
  }
  return null;
}

export function classifyRemiSheet(sheet, table, columns) {
  const headings = sheet.rows.slice(0, Math.max(1, Math.min(table.headerRowIndex, 10)))
    .filter(row => row.filter(cell => String(cell ?? '').trim()).length === 1)
    .map(row => normHeader(row.find(cell => String(cell ?? '').trim())));
  const fields = new Set(columns.map(column => column.field));
  const headers = table.headers.map(normHeader);
  const invoice = headings.some(line => /^(?:(?:tax|commercial|pro forma) )?invoice\b/.test(line));
  const quote = headings.some(line => /^(?:quotation|quote|estimate)\b/.test(line));
  const contract = headings.some(line => /^(?:(?:service|subscription|master service) )?(?:agreement|contract)\b/.test(line));
  const renewalDate = columns.some(column => column.field === 'renewal_date'
    && /\b(?:renewal|renew on|expiry|expir(?:ation|es|ing)|exp date|contract end|subscription end|amc end)\b/.test(normHeader(column.header)));
  const renewalTitle = [sheet.name, ...headings].some(title => /\brenewals?\b/.test(normHeader(title)));
  if (invoice || (!renewalDate && (fields.has('invoice_number') || headers.some(header => /^(?:invoice date|payment due|payment due date|amount due)$/.test(header))))) return 'invoice';
  if (quote || (!renewalDate && fields.has('quotation_number'))) return 'quotation';
  if (contract && !renewalTitle) return 'contract';
  if (table.data.length && fields.has('client_name') && (fields.has('service') || fields.has('product')) && (renewalDate || renewalTitle)) return 'renewal';
  return 'unknown';
}

function sortKeys(_key, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
}

export function remiApproval(sessionId, sheetIndex, ctx, mapping, options, result) {
  const proof = createHmac('sha256', approvalKey);
  proof.update(JSON.stringify([sessionId, sheetIndex, ctx.tenantId, ctx.deptId, mapping, options, result.required], sortKeys));
  for (const row of result.rows) {
    proof.update(JSON.stringify([row.row, row.status, row.decision, row.rec, row.category, row.dup, row.missing], sortKeys));
  }
  return proof.digest('base64url');
}
