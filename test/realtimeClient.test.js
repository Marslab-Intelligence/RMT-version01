import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subscribeRealtime } from '../src/lib/realtimeClient.js';

const settle = () => new Promise(resolve => setImmediate(resolve));

test('realtime cancels old handshakes and opens one stream for visible subscribers', async (t) => {
  const document = new EventTarget();
  document.visibilityState = 'visible';
  const window = new EventTarget();
  const streams = [];
  const tickets = [];
  const timers = new Map();

  class FakeEventSource {
    constructor(url) {
      this.url = url;
      streams.push(this);
    }

    close() {
      this.closed = true;
    }
  }

  t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
    timers.set(delay, callback);
    return delay;
  });
  t.mock.method(globalThis, 'clearTimeout', delay => timers.delete(delay));
  Object.assign(globalThis, { document, window, EventSource: FakeEventSource });
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.EventSource;
  });

  const requestTicket = signal => new Promise(resolve => tickets.push({ signal, resolve }));
  const events = [];
  const first = subscribeRealtime({ requestTicket, onMessage: e => events.push(e.data) });
  first();
  const second = subscribeRealtime({ requestTicket, onMessage: e => events.push(e.data) });
  const third = subscribeRealtime({ requestTicket, onMessage: e => events.push(e.data) });
  try {
    assert.equal(tickets.length, 2);
    assert(tickets[0].signal.aborted);
    tickets[0].resolve('stale');
    tickets[1].resolve('first');
    await settle();
    assert.equal(streams.length, 1);
    streams[0].onmessage({ data: 'renewals_updated' });
    assert.deepEqual(events, ['renewals_updated', 'renewals_updated']);

    document.visibilityState = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    assert(streams[0].closed);
    window.dispatchEvent(new Event('online'));
    assert.equal(tickets.length, 2);

    document.visibilityState = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    assert.equal(tickets.length, 3);
    tickets[2].resolve('new');
    await settle();
    assert.equal(streams.length, 2);
    assert.match(streams[1].url, /ticket=new$/);

    streams[1].onerror();
    assert(streams[1].closed);
    timers.get(5000)();
    assert.equal(tickets.length, 4);
    tickets[3].resolve('reconnected');
    await settle();
    assert.equal(streams.length, 3);
    assert.match(streams[2].url, /ticket=reconnected$/);
  } finally {
    second();
    third();
  }
  assert(streams[2].closed);
  assert.equal(timers.size, 0);
});
