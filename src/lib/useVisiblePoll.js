import { useCallback, useEffect, useRef } from 'react';

export default function useVisiblePoll(load, interval, enabled = true, event, startDelay = 0) {
  const trigger = useRef(null);
  useEffect(() => {
    if (!enabled) return;
    let request;

    const run = async () => {
      if (request || document.hidden) return;
      const controller = new AbortController();
      request = controller;
      try {
        await load(controller.signal);
      } catch (error) {
        if (!controller.signal.aborted) console.error('Background refresh failed:', error);
      } finally {
        if (request === controller) request = null;
      }
    };

    const cancel = () => {
      request?.abort();
      request = null;
    };
    const onVisibility = () => {
      if (document.hidden) cancel();
      else run();
    };
    trigger.current = run;
    const start = startDelay ? setTimeout(run, startDelay) : null;
    if (!startDelay) run();
    const timer = interval ? setInterval(run, interval) : null;
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', run);
    if (event) window.addEventListener(event, run);
    return () => {
      trigger.current = null;
      clearTimeout(start);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', run);
      if (event) window.removeEventListener(event, run);
      cancel();
    };
  }, [load, interval, enabled, event, startDelay]);
  return useCallback(() => trigger.current?.(), []);
}
