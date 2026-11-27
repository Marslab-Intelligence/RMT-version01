import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticateToken } from '../middleware/auth.js';

const router = Router();
const photonUrl = process.env.FIELD_MAP_PHOTON_URL || 'https://photon.komoot.io/';
const limiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

function formatPlace({ geometry, properties = {} }) {
  const [lng, lat] = geometry?.coordinates || [];
  if (geometry?.type !== 'Point' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const street = [properties.housenumber, properties.street].filter(Boolean).join(' ') || properties.name || '';
  const city = properties.city || properties.locality || properties.district || properties.county || '';
  const name = properties.name || street || city;
  if (!name) return null;

  return {
    id: `${lat},${lng}:${name}`,
    name,
    street,
    city,
    cp: properties.postcode || '',
    raw: [...new Set([name, street, properties.district, city, properties.state, properties.postcode].filter(Boolean))].join(', '),
    lat,
    lng,
  };
}

async function lookup(res, endpoint, params) {
  try {
    const url = new URL(endpoint, photonUrl.endsWith('/') ? photonUrl : photonUrl + '/');
    url.search = new URLSearchParams({ lang: 'en', ...params });
    const response = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: 'error' });
    if (!response.ok) {
      return res.status(response.status === 429 ? 429 : 502).json({ error: 'Place lookup is temporarily unavailable.' });
    }

    const { features } = await response.json();
    return res.json(features.map(formatPlace).filter(Boolean));
  } catch {
    return res.status(502).json({ error: 'Place lookup is temporarily unavailable.' });
  }
}

router.get('/search', authenticateToken, limiter, (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 2 || q.length > 200) return res.status(400).json({ error: 'Enter a place or address between 2 and 200 characters.' });
  return lookup(res, 'api', { q, countrycode: 'IN', limit: '6' });
});

router.get('/reverse', authenticateToken, limiter, (req, res) => {
  const { lat, lng } = req.query;
  if (![lat, lng].every(value => typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) ||
    Math.abs(Number(lat)) > 90 || Math.abs(Number(lng)) > 180) {
    return res.status(400).json({ error: 'Invalid map coordinates.' });
  }
  return lookup(res, 'reverse', { lat, lon: lng, radius: '0.3', limit: '1' });
});

export default router;
