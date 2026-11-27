import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { runPortfolioBriefing } from '../agent/portfolioBriefing.js';
import { createOpenAILiveProvider, createRemiVoiceSessions, VoiceError } from '../services/remiVoice.js';

const router = Router();
const provider = createOpenAILiveProvider();
const seconds = Number(process.env.REMI_VOICE_SESSION_SECONDS) || 300;
const sessions = createRemiVoiceSessions(provider, {
  durationMs: Math.min(Math.max(seconds, 30), 900) * 1000,
});

router.use(authenticateToken, requireRole('super_admin', 'dept_admin', 'user', 'ceo'), (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

const sessionLimiter = rateLimit({
  windowMs: 60000,
  limit: 4,
  keyGenerator: (req) => `${req.user.tenantId}:${req.user.id}`,
});

const respond = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    if (error instanceof VoiceError) return res.status(error.status).json({ error: error.message });
    console.error('[remi voice] request failed', error.name);
    return res.status(502).json({ error: 'Voice mode could not complete the request.' });
  }
};

router.get('/config', (_req, res) => res.json(provider.config));

router.post('/sessions', sessionLimiter, respond(async (req, res) => {
  const result = await sessions.start(req.user, req.body?.sdp, req.body?.voice);
  if (res.destroyed) await sessions.end(result.id, req.user);
  else res.status(201).json(result);
}));

router.delete('/sessions/:id', respond(async (req, res) => {
  await sessions.end(req.params.id, req.user);
  res.sendStatus(204);
}));

router.post('/sessions/:id/briefing', respond(async (req, res) => {
  const result = await sessions.briefing(req.params.id, req.user, req.body?.delegationId,
    () => runPortfolioBriefing(req.user, req.tenant));
  res.json(result);
}));

export default router;
