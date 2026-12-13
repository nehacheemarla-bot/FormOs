import { useContext } from 'react';
import { AuthContext, type AuthContextValue } from './AuthProvider';

/** Accesses authenticated Supabase user state, login/logout actions, and runtime cleanup registration. */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be called within AuthProvider.');
  }
  return ctx;
}
