import { Router } from 'express';
import https from 'https';

const router = Router();
const STREET_TILE_URL = (process.env.FIELD_MAP_STREET_TILE_URL || 'https://tile.openstreetmap.org').replace(/\/$/, '');
const ESRI_TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';
const STREET_STYLES = new Set(['osm', 'voyager', 'dark']);
const CACHE_HEADERS = ['cache-control', 'expires', 'etag', 'last-modified', 'age'];

// /osm uses a new browser cache key so previously cached CARTO tiles are skipped.
router.get(['/:z/:x/:yFile', '/:style/:z/:x/:yFile'], (req, res) => {
  const { style = 'voyager', z, x, yFile } = req.params;
  const isSatellite = style === 'satellite';
  if (!isSatellite && !STREET_STYLES.has(style)) {
    return res.status(404).json({ error: 'Unknown map style.' });
  }

  const tile = /^(\d+)(@2x)?\.png$/.exec(yFile);
  const maxZoom = style === 'osm' || isSatellite ? 19 : 20;
  const dimension = 2 ** Number(z);
  if (!/^\d+$/.test(z) || !/^\d+$/.test(x) || !tile || Number(z) > maxZoom ||
    Number(x) >= dimension || Number(tile[1]) >= dimension) {
    return res.status(400).json({ error: 'Invalid tile coordinates.' });
  }

  const y = tile[1];
  const url = isSatellite ? `${ESRI_TILE_URL}/${z}/${y}/${x}` : `${STREET_TILE_URL}/${z}/${x}/${y}.png`;
  const headers = { 'User-Agent': 'MarsLab-RenewalSystem/1.0 (contact@marslab.work)' };
  for (const name of ['referer', 'if-none-match', 'if-modified-since']) {
    const value = req.get(name);
    if (value) headers[name] = value;
  }

  const upstream = https.get(url, { headers, timeout: 5000 }, (upstreamRes) => {
    const { statusCode, headers: upstreamHeaders } = upstreamRes;
    if (statusCode !== 200 && statusCode !== 304) {
      upstreamRes.resume();
      res.status(statusCode).end();
      return;
    }

    const contentType = upstreamHeaders['content-type'];
    if (statusCode === 200 && !/^image\/(png|jpeg)(?:;|$)/i.test(contentType || '')) {
      upstreamRes.resume();
      res.status(502).end();
      return;
    }

    for (const name of CACHE_HEADERS) {
      if (upstreamHeaders[name]) res.setHeader(name, upstreamHeaders[name]);
    }
    if (!upstreamHeaders['cache-control'] && !upstreamHeaders.expires && statusCode === 200) {
      res.setHeader('Cache-Control', isSatellite ? 'public, max-age=86400' : 'public, max-age=604800');
    }
    if (statusCode === 304) {
      upstreamRes.resume();
      res.status(304).end();
      return;
    }

    res.setHeader('Content-Type', contentType);
    upstreamRes.on('error', () => res.destroy());
    upstreamRes.pipe(res);
  }).on('error', (err) => {
    if (res.destroyed) return;
    console.error('Tile proxy error:', err.message);
    if (res.headersSent) res.destroy();
    else res.status(502).end();
  });
  upstream.on('timeout', () => upstream.destroy(new Error('Upstream tile request timed out')));
  res.on('close', () => {
    if (!res.writableEnded) upstream.destroy();
  });
});

export default router;
