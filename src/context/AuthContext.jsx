import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { readSharedLogoutLocation } from '../lib/browserLocation';

const AuthContext = createContext(null);
const REFRESH_LEAD = 2 * 60 * 1000;
const REFRESH_RETRY = 30 * 1000;
const SESSION_REQUEST_DEADLINE = 15 * 1000;
const READ_REQUEST_DEADLINE = 60 * 1000;

function getTokenExpiry(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).exp * 1000;
  } catch {
    return null;
  }
}

function withSessionLock(signal, run) {
  // Refresh rotates an HttpOnly cookie shared by every tab on this origin.
  return navigator.locks ? navigator.locks.request('rmt-session', { signal }, run) : run();
}

function waitForRefresh(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [restoreError, setRestoreError] = useState(false);
  const tokenRef = useRef(null);
  const refreshRef = useRef(null);
  const restoreVersion = useRef(0);
  const signingOut = useRef(false);

  const applySession = useCallback((data) => {
    tokenRef.current = data?.token ?? null;
    setToken(tokenRef.current);
    setUser(data?.user ?? null);
    setRestoreError(false);
  }, []);

  const cancelRefresh = useCallback(() => {
    refreshRef.current?.controller.abort();
    refreshRef.current = null;
  }, []);

  const silentRefresh = useCallback(() => {
    if (signingOut.current) return Promise.resolve(null);
    if (refreshRef.current) return refreshRef.current.promise;

    const controller = new AbortController();
    const { signal } = controller;
    const deadline = setTimeout(() => controller.abort(new Error('Session request timed out')), SESSION_REQUEST_DEADLINE);
    const promise = Promise.resolve().then(() => withSessionLock(signal, async () => {
      const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include', signal });
      if (res.status === 401 || res.status === 403) {
        signal.throwIfAborted();
        if (!signingOut.current) applySession(null);
        return null;
      }
      if (!res.ok) throw new Error(`Session refresh failed (HTTP ${res.status})`);
      const data = await res.json();
      if (!data.token || !data.user) throw new Error('Invalid session response');
      signal.throwIfAborted();
      if (signingOut.current) return null;
      applySession(data);
      return data.token;
    })).finally(() => {
      clearTimeout(deadline);
      if (refreshRef.current?.controller === controller) refreshRef.current = null;
    });
    refreshRef.current = { controller, promise };
    return promise;
  }, [applySession]);

  const getValidToken = useCallback(async (signal) => {
    signal?.throwIfAborted();
    const activeToken = tokenRef.current;
    const expiry = getTokenExpiry(activeToken);
    if (expiry && Date.now() >= expiry - REFRESH_RETRY) {
      try {
        return await waitForRefresh(silentRefresh(), signal);
      } catch {
        signal?.throwIfAborted();
        return Date.now() < expiry ? tokenRef.current : null;
      }
    }
    return activeToken;
  }, [silentRefresh]);

  const authFetch = useCallback(async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    const deadline = method === 'GET' || method === 'HEAD' ? AbortSignal.timeout(READ_REQUEST_DEADLINE) : null;
    const signal = deadline && options.signal ? AbortSignal.any([options.signal, deadline]) : deadline || options.signal;
    const headers = new Headers(options.headers);
    if (headers.has('Authorization')) return fetch(url, { ...options, headers, signal });

    const activeToken = await getValidToken(signal);
    signal?.throwIfAborted();
    if (activeToken) headers.set('Authorization', `Bearer ${activeToken}`);
    const response = await fetch(url, { ...options, headers, signal });
    if (response.status !== 401 || !activeToken) return response;

    // A concurrent refresh may already have rotated the access token.
    let refreshed = tokenRef.current;
    if (refreshed === activeToken) {
      try {
        refreshed = await waitForRefresh(silentRefresh(), signal);
      } catch {
        signal?.throwIfAborted();
        return response;
      }
    }
    signal?.throwIfAborted();
    if (!refreshed) return response;
    headers.set('Authorization', `Bearer ${refreshed}`);
    return fetch(url, { ...options, headers, signal });
  }, [getValidToken, silentRefresh]);

  const restoreSession = useCallback(async () => {
    const version = ++restoreVersion.current;
    setLoading(true);
    setRestoreError(false);
    try {
      await silentRefresh();
    } catch (error) {
      if (restoreVersion.current === version && error.name !== 'AbortError') setRestoreError(true);
    } finally {
      if (restoreVersion.current === version) setLoading(false);
    }
  }, [silentRefresh]);

  useEffect(() => {
    restoreSession();
    return () => {
      ++restoreVersion.current;
      cancelRefresh();
    };
  }, [restoreSession, cancelRefresh]);

  useEffect(() => {
    const expiry = getTokenExpiry(token);
    if (!expiry) return;
    let timer;
    let active = true;

    const refresh = async () => {
      clearTimeout(timer);
      if (document.hidden) return;
      try {
        await silentRefresh();
      } catch {
        if (active) timer = setTimeout(refresh, REFRESH_RETRY);
      }
    };

    const onVisibility = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      timer = setTimeout(refresh, Math.max(0, expiry - Date.now() - REFRESH_LEAD));
    };
    timer = setTimeout(refresh, Math.max(REFRESH_RETRY, expiry - Date.now() - REFRESH_LEAD));
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onVisibility);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onVisibility);
    };
  }, [token, silentRefresh]);

  const login = useCallback((data) => {
    ++restoreVersion.current;
    cancelRefresh();
    applySession(data);
    setLoading(false);
  }, [applySession, cancelRefresh]);

  const logout = useCallback(async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    const pending = refreshRef.current?.promise;
    const locationRequest = readSharedLogoutLocation(user?.id).catch(() => ({ status: 'unavailable' }));
    applySession(null);
    // Let an active rotation finish so logout revokes the latest cookie.
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), SESSION_REQUEST_DEADLINE);
    try {
      const location = await locationRequest;
      await pending?.catch(() => {});
      await withSessionLock(controller.signal, () => fetch('/api/auth/logout', {
        method: 'POST', credentials: 'include', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ location, locationUserId: user?.id }),
      }));
    } catch (error) {
      console.warn('Logout API call failed:', error.message);
    } finally {
      clearTimeout(deadline);
      signingOut.current = false;
    }
  }, [applySession, user?.id]);

  const value = useMemo(
    () => ({ user, token, loading, restoreError, restoreSession, login, logout, getValidToken, authFetch, setUser }),
    [user, token, loading, restoreError, restoreSession, login, logout, getValidToken, authFetch]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
