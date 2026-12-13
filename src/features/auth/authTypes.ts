export type AuthStatus =
  | 'loading'
  | 'authenticated'
  | 'unauthenticated'
  | 'misconfigured';

export interface AuthUserProfile {
  id: string;
  email: string;
  fullName: string;
  initials: string;
  provider: string;
  emailConfirmed: boolean;
}

export interface AuthSessionSnapshot {
  status: AuthStatus;
  user: AuthUserProfile | null;
  accessToken: string | null;
  expiresAtSec: number | null;
  configError: string | null;
  authError: string | null;
  notice: string | null;
  isPasswordRecovery: boolean;
}

export type AuthActionResult<T = void> =
  | {
      ok: true;
      data?: T;
      message?: string;
    }
  | {
      ok: false;
      error: string;
      code?: string;
    };

export interface RegisterCredentialsInput {
  fullName: string;
  email: string;
  password: string;
}

export interface LoginCredentialsInput {
  email: string;
  password: string;
}

export interface AuthStateChangePayload {
  event:
    | 'INITIAL_SESSION'
    | 'SIGNED_IN'
    | 'SIGNED_OUT'
    | 'TOKEN_REFRESHED'
    | 'USER_UPDATED'
    | 'PASSWORD_RECOVERY';
  snapshot: AuthSessionSnapshot;
}

export interface AuthServiceAdapter {
  getConfigStatus: () => {
    configured: boolean;
    googleOAuthEnabled: boolean;
    error: string | null;
  };
  getInitialSession: () => Promise<AuthSessionSnapshot>;
  onAuthStateChange: (
    listener: (payload: AuthStateChangePayload) => void,
  ) => () => void;
  signUp: (input: RegisterCredentialsInput) => Promise<
    AuthActionResult<{
      requiresEmailConfirmation: boolean;
      user: AuthUserProfile | null;
    }>
  >;
  signInWithPassword: (
    input: LoginCredentialsInput,
  ) => Promise<AuthActionResult<AuthUserProfile>>;
  signOut: () => Promise<AuthActionResult>;
  sendPasswordResetEmail: (email: string) => Promise<AuthActionResult>;
  updatePassword: (newPassword: string) => Promise<AuthActionResult>;
  signInWithGoogle: (redirectPath?: string) => Promise<AuthActionResult>;
  exchangeCodeForSession?: (code: string) => Promise<AuthActionResult>;
}
