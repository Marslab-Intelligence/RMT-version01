import test from 'node:test';
import assert from 'node:assert/strict';
import { createOpenAILiveProvider, createRemiVoiceSessions } from '../server/services/remiVoice.js';

const offer = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
const owner = { id: 7, tenantId: 'tenant-a' };

test('disabled voice does not call OpenAI', async () => {
  const provider = createOpenAILiveProvider({}, () => assert.fail('Voice must remain offline'));
  assert.equal(provider.config.available, false);
  await assert.rejects(provider.start(offer, 'marin'), { status: 503 });
});

test('Live offer uses the documented WebRTC contract and a restricted client channel', async () => {
  const requests = [];
  const provider = createOpenAILiveProvider({ REMI_VOICE_ENABLED: 'true', REMI_VOICE_OPENAI_API_KEY: 'test-only' },
    async (url, options) => {
      requests.push({ url, options });
      if (url.endsWith('/hangup')) return new Response(null, { status: 204 });
      return Response.json({ session: { id: 'live_test' }, transport: { type: 'webrtc', sdp: 'test-answer' } });
    });
  await assert.rejects(provider.start(offer, 'invalid'), { status: 400 });
  await assert.rejects(provider.start('invalid', 'marin'), { status: 400 });
  assert.deepEqual(await provider.start(offer, 'marin'), { id: 'live_test', answer: 'test-answer' });
  await provider.end('live_test');
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, 'https://api.openai.com/v1/live/sessions');
  const payload = JSON.parse(requests[0].options.body);
  assert.deepEqual(payload.transport, { type: 'webrtc', sdp: offer });
  assert.equal(payload.session.model, 'gpt-live-1.1');
  assert.equal(payload.session.delegation.type, 'client');
  assert.ok(!payload.session.client.data_channel.allowed_client_events.includes('session.update'));
  assert.equal(requests[1].url, 'https://api.openai.com/v1/live/sessions/live_test/hangup');
});

test('voice capacity and briefings are owner-scoped and replay-safe', async () => {
  const ended = [];
  const sessions = createRemiVoiceSessions({
    start: async () => ({ id: 'provider-id', answer: 'test-answer' }),
    end: async (id) => { ended.push(id); },
  });
  const session = await sessions.start(owner, offer, 'marin');
  try {
    await assert.rejects(sessions.start(owner, offer, 'marin'), { status: 429 });
    const otherTenant = { ...owner, tenantId: 'tenant-b' };
    const otherUser = { ...owner, id: 8 };
    await assert.rejects(sessions.end(session.id, otherTenant), { status: 404 });
    assert.throws(() => sessions.briefing(session.id, otherUser, 'call_1', () => {}), { status: 404 });
    let calls = 0;
    const load = () => ++calls;
    const first = sessions.briefing(session.id, owner, 'call_1', load);
    const duplicate = sessions.briefing(session.id, owner, 'call_1', load);
    assert.deepEqual(await Promise.all([first, duplicate]), [1, 1]);
    assert.equal(calls, 1);
  } finally {
    await sessions.end(session.id, owner);
  }
  assert.deepEqual(ended, ['provider-id']);
});

test('the server ends an expired voice session without a browser request', async () => {
  let resolveEnded;
  const ended = new Promise(resolve => { resolveEnded = resolve; });
  const sessions = createRemiVoiceSessions({
    start: async () => ({ id: 'expiring', answer: 'test-answer' }),
    end: async id => resolveEnded(id),
  }, { durationMs: 20 });
  await sessions.start(owner, offer, 'marin');
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(await ended, 'expiring');
});
