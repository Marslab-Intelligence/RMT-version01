import React, { createContext, useContext, useCallback, useMemo } from 'react';
import useResource from '../lib/useResource';
import { useAuth } from './AuthContext';

const DEFAULT_TERMS = { client: 'Client', clients: 'Clients', renewal: 'Renewal', renewals: 'Renewals', service: 'Service', services: 'Services', owner: 'Contact person', value: 'Contract value', vendor: 'Vendor' };
const Ctx = createContext({ terms: DEFAULT_TERMS, t: (k, d) => DEFAULT_TERMS[k] || d || k, config: null, refresh: () => {} });

// Loads the tenant's domain configuration once after login: terminology, custom attributes, workflow, types.
export function DomainProvider({ children }) {
  const { user, authFetch } = useAuth();
  const enabled = Boolean(user) && !['ceo', 'infra_manager', 'master_admin', 'master'].includes(user?.role);
  const load = useCallback(async (signal) => {
    const response = await authFetch('/api/domain/config', { signal });
    if (!response.ok) throw new Error('Could not load the business configuration.');
    return response.json();
  }, [authFetch]);
  const { data: config, error, reload: refresh } = useResource(load, 0, enabled);
  const terms = useMemo(() => ({ ...DEFAULT_TERMS, ...(config?.terminology || {}) }), [config]);
  const value = useMemo(() => ({ terms, t: (k, d) => terms[k] || d || k, config, error, refresh }), [terms, config, error, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useDomain = () => useContext(Ctx);
