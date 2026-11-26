import { useCallback, useEffect, useRef, useState } from 'react';

export default function useResource(load, delay = 0, enabled = true) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const runRef = useRef(null);

  useEffect(() => {
    if (!enabled) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    let request;
    let timer;
    const run = async () => {
      clearTimeout(timer);
      request?.abort();
      const controller = new AbortController();
      const { signal } = controller;
      request = controller;
      setLoading(true);
      setError(null);
      try {
        const result = await load(signal);
        if (signal.aborted) return;
        if (result == null) throw new Error('The server returned an empty response.');
        setData(result);
      } catch (error) {
        if (signal.aborted) return;
        setError(error.message || 'Could not load this view.');
      } finally {
        if (!signal.aborted) setLoading(false);
        controller.abort();
      }
    };

    runRef.current = run;
    if (delay) timer = setTimeout(run, delay);
    else run();
    return () => {
      runRef.current = null;
      clearTimeout(timer);
      request?.abort();
    };
  }, [load, delay, enabled]);

  const reload = useCallback(() => runRef.current?.(), []);
  return { data, error, loading, reload };
}
