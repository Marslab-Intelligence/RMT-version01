import db from '../db.js';

const DEFAULT_PROFILE = { displayName: 'Remi', timeZone: null };

export function validateRemiProfile(body) {
  const { displayName, timeZone } = body || {};
  if (typeof displayName !== 'string' || displayName.trim().length > 40 || /[\p{Cc}\p{Cf}]/u.test(displayName)) {
    throw new Error('Choose an assistant name up to 40 characters.');
  }
  if (typeof timeZone !== 'string' || timeZone.trim().length > 64) {
    throw new Error('Enter a valid time zone.');
  }
  const zone = timeZone.trim();
  if (zone) {
    try {
      // Numeric offsets do not track daylight saving changes.
      if (/^[+-]/.test(zone)) throw new RangeError();
      new Intl.DateTimeFormat('en', { timeZone: zone });
    } catch {
      throw new Error('Enter a valid time zone, such as Asia/Kolkata.');
    }
  }
  return { displayName: displayName.trim() || DEFAULT_PROFILE.displayName, timeZone: zone || null };
}

export async function getRemiProfile({ tenantId, id }) {
  const { rows: [profile] } = await db.query(
    'SELECT display_name AS "displayName", time_zone AS "timeZone" FROM remi_profiles WHERE tenant_id = $1 AND user_id = $2',
    [tenantId, id],
  );
  return profile ?? DEFAULT_PROFILE;
}

export async function saveRemiProfile({ tenantId, id }, profile) {
  const { rows: [saved] } = await db.query(
    `INSERT INTO remi_profiles (tenant_id, user_id, display_name, time_zone)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (tenant_id, user_id) DO UPDATE
     SET display_name = EXCLUDED.display_name, time_zone = EXCLUDED.time_zone, updated_at = NOW()
     RETURNING display_name AS "displayName", time_zone AS "timeZone"`,
    [tenantId, id, profile.displayName, profile.timeZone],
  );
  return saved;
}
