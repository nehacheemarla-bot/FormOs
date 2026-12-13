import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  setActiveStorageUserScope,
} from '../../services/userStorageScope';
import { useAppStore } from '../../stores/appStore';
import { ConfirmationDialog } from '../../components/ui';
import {
  defaultAuthService,
  setLatestAccessToken,
} from './authService';
import type {
  AuthActionResult,
  AuthServiceAdapter,
  AuthSessionSnapshot,
  AuthUserProfile,
  LoginCredentialsInput,
  RegisterCredentialsInput,
} from './authTypes';

export type RuntimeCleanupHandler = () => Promise<void> | void;

export interface AuthContextValue extends AuthSessionSnapshot {
  googleOAuthEnabled: boolean;
  signingOut: boolean;
  signUp: (input: RegisterCredentialsInput) => Promise<
    AuthActionResult<{
      requiresEmailConfirmation: boolean;
      user: AuthUserProfile | null;
    }>
  >;
  signInWithPassword: (
    input: LoginCredentialsInput,
  ) => Promise<AuthActionResult<AuthUserProfile>>;
  signInWithGoogle: (redirectPath?: string) => Promise<AuthActionResult>;
  sendPasswordResetEmail: (email: string) => Promise<AuthActionResult>;
  updatePassword: (newPassword: string) => Promise<AuthActionResult>;
  exchangeCodeForSession: (code: string) => Promise<AuthActionResult>;
  requestLogout: (options?: { forceConfirm?: boolean; redirectTo?: string }) => Promise<boolean>;
  registerRuntimeCleanup: (handler: RuntimeCleanupHandler) => () => void;
  clearAuthNotices: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: ReactNode;
  authService?: AuthServiceAdapter;
  initialSnapshot?: AuthSessionSnapshot;
  onNavigate?: (path: string, options?: { replace?: boolean }) => void;
}

function isWorkoutActiveForSignOutConfirmation(status: string): boolean {
  return status === 'active' || status === 'paused' || status === 'resting';
}

export function AuthProvider({
  children,
  authService = defaultAuthService,
  initialSnapshot,
  onNavigate,
}: AuthProviderProps) {
  const initialConfig = authService.getConfigStatus();

  const [snapshot, setSnapshot] = useState<AuthSessionSnapshot>(() => {
    if (initialSnapshot) {
      return initialSnapshot;
    }
    if (!initialConfig.configured) {
      return {
        status: 'misconfigured',
        user: null,
        accessToken: null,
        expiresAtSec: null,
        configError: initialConfig.error,
        authError: null,
        notice: null,
        isPasswordRecovery: false,
      };
    }
    return {
      status: 'loading',
      user: null,
      accessToken: null,
      expiresAtSec: null,
      configError: null,
      authError: null,
      notice: null,
      isPasswordRecovery: false,
    };
  });

  const [signingOut, setSigningOut] = useState(false);
  const [confirmActiveLogoutOpen, setConfirmActiveLogoutOpen] = useState(false);
  const pendingLogoutRedirectRef = useRef<string>('/login');
  const runtimeCleanupSetRef = useRef<Set<RuntimeCleanupHandler>>(new Set());
  const activeUserIdRef = useRef<string | null>(initialSnapshot?.user?.id ?? null);

  // Sync user scope synchronously on explicit initialSnapshot (important for deterministic SSR/unit tests)
  if (initialSnapshot) {
    setLatestAccessToken(initialSnapshot.accessToken ?? null);
    const desiredUid = initialSnapshot.status === 'authenticated' ? initialSnapshot.user?.id ?? null : null;
    setActiveStorageUserScope(desiredUid);
  }

  const runRuntimeCleanups = useCallback(async () => {
    const handlers = Array.from(runtimeCleanupSetRef.current);
    for (const handler of handlers) {
      try {
        await handler();
      } catch {
        // Ignore cleanup hook failures so logout still proceeds cleanly.
      }
    }
  }, []);

  const syncScopeForSnapshot = useCallback(
    async (next: AuthSessionSnapshot) => {
      const nextUserId = next.status === 'authenticated' && next.user ? next.user.id : null;
      setLatestAccessToken(next.accessToken);
      if (activeUserIdRef.current !== nextUserId) {
        const hadPreviousUser = activeUserIdRef.current !== null;
        activeUserIdRef.current = nextUserId;
        if (hadPreviousUser) {
          await runRuntimeCleanups();
        }
        setActiveStorageUserScope(nextUserId);
        useAppStore.getState().switchUserAccountScope(nextUserId);
      }
    },
    [runRuntimeCleanups],
  );

  // Single initial session restoration + single Supabase auth subscription
  useEffect(() => {
    if (initialSnapshot) {
      return;
    }

    let mounted = true;
    void authService.getInitialSession().then(async (initial) => {
      if (!mounted) return;
      await syncScopeForSnapshot(initial);
      if (!mounted) return;
      setSnapshot(initial);
    });

    const unsubscribe = authService.onAuthStateChange((payload) => {
      if (!mounted) return;
      void (async () => {
        await syncScopeForSnapshot(payload.snapshot);
        if (!mounted) return;
        setSnapshot(payload.snapshot);
      })();
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [authService, initialSnapshot, syncScopeForSnapshot]);

  const registerRuntimeCleanup = useCallback((handler: RuntimeCleanupHandler) => {
    runtimeCleanupSetRef.current.add(handler);
    return () => {
      runtimeCleanupSetRef.current.delete(handler);
    };
  }, []);

  const executeLogout = useCallback(
    async (redirectTo = '/login') => {
      setSigningOut(true);
      try {
        const currentWorkoutStatus = useAppStore.getState().workout.status;
        if (isWorkoutActiveForSignOutConfirmation(currentWorkoutStatus)) {
          useAppStore.getState().cancelWorkoutSession(Date.now(), 'signed_out');
        }
        await runRuntimeCleanups();
        await authService.signOut();
        activeUserIdRef.current = null;
        setLatestAccessToken(null);
        setActiveStorageUserScope(null);
        useAppStore.getState().switchUserAccountScope(null);

        const cfg = authService.getConfigStatus();
        setSnapshot({
          status: cfg.configured ? 'unauthenticated' : 'misconfigured',
          user: null,
          accessToken: null,
          expiresAtSec: null,
          configError: cfg.configured ? null : cfg.error,
          authError: null,
          notice: 'Signed out cleanly.',
          isPasswordRecovery: false,
        });
        onNavigate?.(redirectTo, { replace: true });
      } finally {
        setSigningOut(false);
      }
    },
    [authService, onNavigate, runRuntimeCleanups],
  );

  const requestLogout = useCallback(
    async (options: { forceConfirm?: boolean; redirectTo?: string } = {}): Promise<boolean> => {
      const targetRedirect = options.redirectTo ?? '/login';
      const currentWorkoutStatus = useAppStore.getState().workout.status;
      if (
        !options.forceConfirm &&
        isWorkoutActiveForSignOutConfirmation(currentWorkoutStatus)
      ) {
        pendingLogoutRedirectRef.current = targetRedirect;
        setConfirmActiveLogoutOpen(true);
        return false;
      }
      await executeLogout(targetRedirect);
      return true;
    },
    [executeLogout],
  );

  const signUp = useCallback(
    async (input: RegisterCredentialsInput) => {
      return authService.signUp(input);
    },
    [authService],
  );

  const signInWithPassword = useCallback(
    async (input: LoginCredentialsInput) => {
      const res = await authService.signInWithPassword(input);
      if (res.ok) {
        const refreshed = await authService.getInitialSession();
        await syncScopeForSnapshot(refreshed);
        setSnapshot(refreshed);
      }
      return res;
    },
    [authService, syncScopeForSnapshot],
  );

  const signInWithGoogle = useCallback(
    (redirectPath?: string) => authService.signInWithGoogle(redirectPath),
    [authService],
  );

  const sendPasswordResetEmail = useCallback(
    (email: string) => authService.sendPasswordResetEmail(email),
    [authService],
  );

  const updatePassword = useCallback(
    (newPassword: string) => authService.updatePassword(newPassword),
    [authService],
  );

  const exchangeCodeForSession = useCallback(
    async (code: string): Promise<AuthActionResult> => {
      if (!authService.exchangeCodeForSession) {
        return { ok: false, error: 'Code exchange is unsupported in this auth adapter.' };
      }
      const res = await authService.exchangeCodeForSession(code);
      if (res.ok) {
        const refreshed = await authService.getInitialSession();
        await syncScopeForSnapshot(refreshed);
        setSnapshot(refreshed);
      }
      return res;
    },
    [authService, syncScopeForSnapshot],
  );

  const clearAuthNotices = useCallback(() => {
    setSnapshot((prev) => ({
      ...prev,
      authError: null,
      notice: null,
    }));
  }, []);

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      ...snapshot,
      googleOAuthEnabled: initialConfig.googleOAuthEnabled,
      signingOut,
      signUp,
      signInWithPassword,
      signInWithGoogle,
      sendPasswordResetEmail,
      updatePassword,
      exchangeCodeForSession,
      requestLogout,
      registerRuntimeCleanup,
      clearAuthNotices,
    }),
    [
      snapshot,
      initialConfig.googleOAuthEnabled,
      signingOut,
      signUp,
      signInWithPassword,
      signInWithGoogle,
      sendPasswordResetEmail,
      updatePassword,
      exchangeCodeForSession,
      requestLogout,
      registerRuntimeCleanup,
      clearAuthNotices,
    ],
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
      <ConfirmationDialog
        open={confirmActiveLogoutOpen}
        title="End active workout and sign out?"
        message="You have an active or paused workout in progress. Signing out stops the camera and voice trainer and clears in-memory workout progress."
        confirmLabel="End Workout & Sign Out"
        cancelLabel="Stay Signed In"
        destructive
        onConfirm={() => {
          setConfirmActiveLogoutOpen(false);
          void executeLogout(pendingLogoutRedirectRef.current);
        }}
        onCancel={() => {
          setConfirmActiveLogoutOpen(false);
        }}
      />
    </AuthContext.Provider>
  );
}
