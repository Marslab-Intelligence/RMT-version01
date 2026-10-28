import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { useAuth } from './AuthContext';

const DEFAULT_TERMS = { client: 'Client', clients: 'Clients', renewal: 'Renewal', renewals: 'Renewals', service: 'Service', services: 'Services', owner: 'Contact person', value: 'Contract value', vendor: 'Vendor' };
const Ctx = createContext({ terms: DEFAULT_TERMS, t: (k, d) => DEFAULT_TERMS[k] || d || k, config: null, refresh: () => {} });

// Loads the tenant's domain configuration once after login: terminology, custom attributes, workflow, types.
export function DomainProvider({ children }) {
  const { token, user } = useAuth();
  const [config, setConfig] = useState(null);
  const refresh = useCallback(async () => {
    if (!token || !user || ['ceo', 'infra_manager', 'master'].includes(user.role)) return;
    try { const r = await fetch('/api/domain/config', { headers: { Authorization: `Bearer ${token}` } }); if (r.ok) setConfig(await r.json()); } catch { /* labels fall back to defaults */ }
  }, [token, user]);
  useEffect(() => { refresh(); }, [refresh]);
  const terms = useMemo(() => ({ ...DEFAULT_TERMS, ...(config?.terminology || {}) }), [config]);
  const value = useMemo(() => ({ terms, t: (k, d) => terms[k] || d || k, config, refresh }), [terms, config, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useDomain = () => useContext(Ctx);
