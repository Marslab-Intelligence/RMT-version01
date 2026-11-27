import db from '../db.js';

export function parseSessionLocation(location) {
  const { status, latitude, longitude, accuracy } = location || {};
  if (status === 'browser' && Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) && Math.abs(longitude) <= 180 &&
    Number.isFinite(accuracy) && accuracy >= 0) {
    return { status, latitude, longitude, accuracy };
  }
  if (['denied', 'unavailable', 'timeout', 'not_shared'].includes(status)) return { status };
  return null;
}

export async function logUserSessionLocation(user, action, req, location = { status: 'not_shared' }) {
  try {
    const { rows } = await db.query(`
      INSERT INTO user_login_logs (
        tenant_id, user_id, action, ip_address, user_agent,
        location_status, latitude, longitude, location_accuracy_m
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING id
    `, [
      user.tenant_id, user.id, action, req.ip || req.socket?.remoteAddress,
      req.get('User-Agent'), location.status,
      location.latitude ?? null, location.longitude ?? null, location.accuracy ?? null,
    ]);
    return rows[0]?.id ?? null;
  } catch (err) {
    console.error('[Session location] Could not record event:', err.message);
    return null;
  }
}
