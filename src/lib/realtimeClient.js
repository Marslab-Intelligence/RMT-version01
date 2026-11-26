// Keep one stream per visible tab. An EventSource holds an HTTP/1.1 connection
// open, so orphaned streams can starve ordinary requests to the same origin.
const subscribers = new Set();
let source = null;
let handshake = null;
let retryTimer;
let heartbeatTimer;

const visible = () => subscribers.size > 0 && document.visibilityState !== 'hidden';

function disconnect() {
  handshake?.abort();
  handshake = null;
  source?.close();
  source = null;
  clearTimeout(retryTimer);
  clearTimeout(heartbeatTimer);
}

function retry() {
  disconnect();
  if (visible()) retryTimer = setTimeout(connect, 5000);
}

async function connect() {
  if (!visible() || source || handshake) return;
  clearTimeout(retryTimer);
  const controller = new AbortController();
  handshake = controller;

  try {
    const { requestTicket } = subscribers.values().next().value;
    const ticket = await requestTicket(controller.signal);
    if (controller.signal.aborted) return;
    if (!ticket) throw new Error('Missing realtime ticket');

    const stream = new EventSource(`/api/renewals/events?ticket=${encodeURIComponent(ticket)}`);
    source = stream;
    function expectHeartbeat() {
      clearTimeout(heartbeatTimer);
      // The server sends a message every 15 seconds.
      heartbeatTimer = setTimeout(retry, 45000);
    }
    expectHeartbeat();
    stream.onmessage = (event) => {
      if (source !== stream) return;
      expectHeartbeat();
      for (const subscriber of subscribers) subscriber.onMessage(event);
    };
    stream.onerror = () => {
      // Native reconnect would reuse an already-consumed, single-use ticket.
      if (source === stream) retry();
    };
  } catch {
    if (!controller.signal.aborted) retry();
  } finally {
    if (handshake === controller) handshake = null;
  }
}

function syncConnection() {
  if (visible()) connect();
  else disconnect();
}

export function subscribeRealtime(subscriber) {
  subscribers.add(subscriber);
  if (subscribers.size === 1) {
    document.addEventListener('visibilitychange', syncConnection);
    window.addEventListener('online', syncConnection);
  }
  connect();

  return () => {
    if (!subscribers.delete(subscriber) || subscribers.size) return;
    document.removeEventListener('visibilitychange', syncConnection);
    window.removeEventListener('online', syncConnection);
    disconnect();
  };
}
