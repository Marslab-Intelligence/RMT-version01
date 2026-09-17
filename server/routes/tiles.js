import { Router } from 'express';
import https from 'https';

const router = Router();
const SUBDOMAINS = ['a', 'b', 'c'];

// GET /api/tiles/:z/:x/:yFile - Proxies map tiles same-origin using native https.get
router.get('/:z/:x/:yFile', (req, res) => {
  const { z, x, yFile } = req.params;

  // SECURITY: these come straight from the URL and are spliced into the
  // upstream request — validate their shape before using them so a crafted
  // path can't be used for path traversal / request smuggling against the
  // upstream tile host.
  if (!/^\d+$/.test(z) || !/^\d+$/.test(x) || !/^\d+\.png$/.test(yFile)) {
    return res.status(400).json({ error: 'Invalid tile coordinates.' });
  }

  const sub = SUBDOMAINS[Math.floor(Math.random() * SUBDOMAINS.length)];
  const url = `https://${sub}.basemaps.cartocdn.com/rastertiles/voyager/${z}/${x}/${yFile}`;

  const requestOptions = {
    headers: {
      'User-Agent': 'MarsLab-RenewalSystem/1.0 (contact@marslab.work)'
    }
  };

  https.get(url, requestOptions, (upstreamRes) => {
    if (upstreamRes.statusCode !== 200) {
      res.status(upstreamRes.statusCode).end();
      return;
    }

    res.setHeader('Content-Type', upstreamRes.headers['content-type'] || 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    upstreamRes.pipe(res);
  }).on('error', (err) => {
    console.error('Tile proxy error:', err.message);
    res.status(502).end();
  });
});

export default router;
