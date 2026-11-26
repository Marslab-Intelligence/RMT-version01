import { useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import useResource from './useResource';

export default function useCeoResource(path) {
  const { authFetch } = useAuth();
  const load = useCallback(async (signal) => {
    const response = await authFetch(`/api/ceo/${path}`, { signal });
    if (!response.ok) throw new Error('Could not load the executive data.');
    return response.json();
  }, [authFetch, path]);
  return useResource(load);
}
