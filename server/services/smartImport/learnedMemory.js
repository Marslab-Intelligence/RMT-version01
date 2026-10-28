// Self-Learning Schema Memory: remembers custom column headers confirmed by each tenant.
import db from '../../db.js';
import { normHeader } from './fields.js';

/**
 * Loads all learned column mappings for a specific tenant.
 * Returns an object: { [normHeader]: { field: string, rawHeader: string, usageCount: number } }
 */
export async function getLearnedMappings(tenantId) {
  if (!tenantId) return {};
  try {
    const { rows } = await db.query(
      `SELECT raw_header, normalized_header, field_key, usage_count 
         FROM smart_import_mappings 
        WHERE tenant_id = $1 
        ORDER BY usage_count DESC, last_used_at DESC`,
      [tenantId]
    );
    const learned = {};
    for (const r of rows) {
      if (!learned[r.normalized_header]) {
        learned[r.normalized_header] = {
          field: r.field_key,
          rawHeader: r.raw_header,
          usageCount: r.usage_count,
        };
      }
    }
    return learned;
  } catch (err) {
    console.error('[SmartImport learnedMemory] getLearnedMappings error:', err.message);
    return {};
  }
}

/**
 * Saves confirmed header-to-field mappings into the tenant's learned dictionary.
 * Upserts each mapping and increments usage_count.
 */
export async function saveLearnedMappings(tenantId, mappingPairs, client = db) {
  if (!tenantId || !mappingPairs || !mappingPairs.length) return 0;
  let saved = 0;
  for (const { rawHeader, fieldKey } of mappingPairs) {
    const norm = normHeader(rawHeader);
    if (!norm || !fieldKey || fieldKey === '__skip__') continue;
    try {
      await client.query(
        `INSERT INTO smart_import_mappings (tenant_id, raw_header, normalized_header, field_key, usage_count, last_used_at)
         VALUES ($1, $2, $3, $4, 1, CURRENT_TIMESTAMP)
         ON CONFLICT (tenant_id, normalized_header)
         DO UPDATE SET 
           field_key = EXCLUDED.field_key,
           raw_header = EXCLUDED.raw_header,
           usage_count = smart_import_mappings.usage_count + 1,
           last_used_at = CURRENT_TIMESTAMP`,
        [tenantId, String(rawHeader).trim().slice(0, 255), norm, fieldKey]
      );
      saved++;
    } catch (err) {
      console.error('[SmartImport learnedMemory] saveLearnedMappings error:', err.message);
    }
  }
  return saved;
}
