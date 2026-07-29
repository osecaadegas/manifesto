/**
 * Session context: who is signed in, which organisation is active, and what
 * they are allowed to do.
 *
 * Permission checks read from here, but they are only ever used to shape the
 * interface. The database enforces the same rules independently.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { MembershipRole, SessionContext } from '@manifesto/types';
import { can, type Permission } from '@manifesto/domain';
import { getBackend } from '../lib/backend';
import type { AuthUser } from '../lib/backend';

const ACTIVE_ORG_KEY = 'manifesto.activeOrganisation';

interface SessionState {
  status: 'loading' | 'signed-out' | 'signed-in';
  user: AuthUser | null;
  context: SessionContext | null;
  activeOrganisationId: string | null;
  roles: MembershipRole[];
  isPlatformAdmin: boolean;
  /** True once the profile exists but onboarding has not been completed. */
  needsOnboarding: boolean;
  can: (permission: Permission) => boolean;
  setActiveOrganisation: (organisationId: string) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionCtx = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }): ReactNode {
  const backend = getBackend();
  const [status, setStatus] = useState<SessionState['status']>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [context, setContext] = useState<SessionContext | null>(null);
  const [activeOrganisationId, setActiveOrganisationIdState] = useState<string | null>(
    () => localStorage.getItem(ACTIVE_ORG_KEY),
  );

  const load = useCallback(async () => {
    try {
      const currentUser = await backend.getCurrentUser();
      if (!currentUser) {
        setUser(null);
        setContext(null);
        setStatus('signed-out');
        return;
      }

      setUser(currentUser);
      const sessionContext = await backend.loadSessionContext();
      setContext(sessionContext);

      // Keep the stored organisation only if the user still belongs to it.
      const available = sessionContext?.memberships.map((m) => m.organisation.id) ?? [];
      setActiveOrganisationIdState((current) => {
        if (current && available.includes(current)) return current;
        const next = available[0] ?? null;
        if (next) localStorage.setItem(ACTIVE_ORG_KEY, next);
        else localStorage.removeItem(ACTIVE_ORG_KEY);
        return next;
      });

      setStatus('signed-in');
    } catch (error) {
      // Never leave the app in a half-loaded state: sign out and say so.
      console.error('Failed to load session', error);
      setUser(null);
      setContext(null);
      setStatus('signed-out');
    }
  }, [backend]);

  useEffect(() => {
    void load();
    return backend.onAuthChange(() => {
      void load();
    });
  }, [backend, load]);

  const setActiveOrganisation = useCallback((organisationId: string) => {
    localStorage.setItem(ACTIVE_ORG_KEY, organisationId);
    setActiveOrganisationIdState(organisationId);
  }, []);

  const signOut = useCallback(async () => {
    await backend.signOut();
    localStorage.removeItem(ACTIVE_ORG_KEY);
    setUser(null);
    setContext(null);
    setStatus('signed-out');
  }, [backend]);

  const roles = useMemo<MembershipRole[]>(() => {
    if (!context || !activeOrganisationId) return [];
    const membership = context.memberships.find((m) => m.organisation.id === activeOrganisationId);
    return membership?.roles ?? [];
  }, [context, activeOrganisationId]);

  const isPlatformAdmin = context?.profile.is_platform_admin ?? false;

  const value = useMemo<SessionState>(
    () => ({
      status,
      user,
      context,
      activeOrganisationId,
      roles,
      isPlatformAdmin,
      needsOnboarding: status === 'signed-in' && context !== null && context.profile.onboarding_completed_at === null,
      can: (permission) => can({ roles, isPlatformAdmin }, permission),
      setActiveOrganisation,
      refresh: load,
      signOut,
    }),
    [status, user, context, activeOrganisationId, roles, isPlatformAdmin, setActiveOrganisation, load, signOut],
  );

  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession(): SessionState {
  const context = useContext(SessionCtx);
  if (!context) throw new Error('useSession must be used inside a SessionProvider');
  return context;
}

/** Convenience hook for screens that require an active organisation. */
export function useActiveOrganisation(): { organisationId: string; roles: MembershipRole[] } {
  const { activeOrganisationId, roles } = useSession();
  if (!activeOrganisationId) {
    throw new Error('No active organisation. This screen must be rendered inside the app shell.');
  }
  return { organisationId: activeOrganisationId, roles };
}
