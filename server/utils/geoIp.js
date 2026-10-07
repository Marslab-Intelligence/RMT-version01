import net from 'net';
import db from '../db.js';

let cachedPublicGeo = null;

/**
 * Resolves geolocation for a given IP address.
 * For local/private addresses, resolves using machine public IP or cached geo.
 */
export async function getGeoFromIp(ip) {
  const cleanIp = (ip || '').replace(/^.*:/, '').trim(); // Strip IPv6 prefix if ::ffff:127.0.0.1
  const isPrivate = !cleanIp || cleanIp === '127.0.0.1' || cleanIp === 'localhost' || cleanIp.startsWith('192.168.') || cleanIp.startsWith('10.');

  try {
    if (isPrivate) {
      if (cachedPublicGeo) return { ...cachedPublicGeo, ip: cleanIp || '127.0.0.1' };
      const res = await fetch('http://ip-api.com/json/?fields=status,country,regionName,city,lat,lon,isp,query');
      if (res.ok) {
        const data = await res.json();
        if (data.status === 'success') {
          cachedPublicGeo = {
            ip: data.query,
            city: data.city || 'Chennai',
            region: data.regionName || 'Tamil Nadu',
            country: data.country || 'India',
            latitude: parseFloat(data.lat) || 13.0895,
            longitude: parseFloat(data.lon) || 80.2739,
            isp: data.isp || 'Broadband ISP',
          };
          return { ...cachedPublicGeo, ip: cleanIp || cachedPublicGeo.ip };
        }
      }
      return {
        ip: cleanIp || '127.0.0.1',
        city: 'Chennai',
        region: 'Tamil Nadu',
        country: 'India',
        latitude: 13.0895,
        longitude: 80.2739,
        isp: 'Local Network',
      };
    }

    // SECURITY: never splice an unvalidated string into the outbound URL —
    // require a well-formed IPv4/IPv6 address before calling the third-party
    // geo-IP lookup, otherwise skip it and fall through to the local default.
    if (!net.isIP(cleanIp)) {
      console.warn('[GeoIP] Skipping lookup for malformed IP:', cleanIp);
      return {
        ip: cleanIp || '127.0.0.1',
        city: 'Chennai',
        region: 'Tamil Nadu',
        country: 'India',
        latitude: 13.0895,
        longitude: 80.2739,
        isp: 'Local Network',
      };
    }

    const res = await fetch(`http://ip-api.com/json/${cleanIp}?fields=status,country,regionName,city,lat,lon,isp,query`);
    if (res.ok) {
      const data = await res.json();
      if (data.status === 'success') {
        return {
          ip: data.query,
          city: data.city,
          region: data.regionName,
          country: data.country,
          latitude: parseFloat(data.lat),
          longitude: parseFloat(data.lon),
          isp: data.isp,
        };
      }
    }
  } catch (err) {
    console.warn('[GeoIP] Error resolving IP:', err.message);
  }

  return {
    ip: cleanIp || '127.0.0.1',
    city: 'Chennai',
    region: 'Tamil Nadu',
    country: 'India',
    latitude: 13.0895,
    longitude: 80.2739,
    isp: 'Local Network',
  };
}

/**
 * Records user login or logout location based on the incoming request IP.
 */
export async function logUserSessionLocation(userId, action, req) {
  if (!userId) return null;
  // SECURITY: req.ip respects Express's `trust proxy` setting (server/index.js
  // sets it to 1, trusting exactly one hop) and validates/parses the
  // X-Forwarded-For chain itself. Reading the header directly here bypassed
  // that trust boundary entirely, letting any client spoof its own IP by
  // simply sending an X-Forwarded-For header.
  const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
  const userAgent = req.headers['user-agent'] || 'Unknown Browser';

  try {
    let tenantId = req.user?.tenantId || req.tenant?.id;
    if (!tenantId) {
      const { rows: uRows } = await db.query('SELECT tenant_id FROM users WHERE id = $1', [userId]);
      tenantId = uRows[0]?.tenant_id || null;
    }

    const geo = await getGeoFromIp(ip);
    const { rows } = await db.query(`
      INSERT INTO user_login_logs (
        tenant_id, user_id, action, ip_address, city, region, country, latitude, longitude, isp, user_agent, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CURRENT_TIMESTAMP)
      RETURNING *
    `, [
      tenantId,
      userId,
      action,
      geo.ip || ip,
      geo.city,
      geo.region,
      geo.country,
      geo.latitude,
      geo.longitude,
      geo.isp,
      userAgent
    ]);
    return rows[0];
  } catch (err) {
    console.error('[GeoIP] Error logging user location:', err.message);
    return null;
  }
}
