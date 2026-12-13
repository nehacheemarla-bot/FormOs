import { useMemo, useState } from 'react';
import {
  Brain,
  Camera,
  Database,
  LogOut,
  Mic,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import { useAuth } from '../features/auth/useAuth';
import type { AuthUserProfile } from '../features/auth/authTypes';
import {
  buildUserScopedStorageKey,
  importLegacyAnonymousDataForUser,
  inspectLegacyAnonymousData,
  USER_DATA_DOMAIN,
  type LegacyAnonymousDataSummary,
} from '../services/userStorageScope';
import {
  formatPreferenceValue,
  getConfirmedPreferences,
  MEMORY_CATEGORY_LABELS,
} from '../engines/trainerMemoryEngine';
import { DEFAULT_LOCAL_PROFILE_ID, type TrainerMemoryRecord } from '../engines/trainerMemoryTypes';
import { runManualClearPreferences } from '../features/agent/workoutLifecycleActions';
import type { CameraErrorInfo, CameraStatus } from '../features/camera/cameraLifecycle';
import type { VoiceConnectionState, VoiceErrorInfo } from '../features/voice/voiceTypes';
import { useAppStore, type ServerHealthStatus } from '../stores/appStore';
import {
  Badge,
  Button,
  Card,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  SectionHeader,
} from '../components/ui';
import { isOnboardingCompleted, setOnboardingCompleted } from './OnboardingPage';

export interface SettingsViewProps {
  authUser?: AuthUserProfile | null;
  signingOut?: boolean;
  legacyDataSummary?: LegacyAnonymousDataSummary | null;
  onSignOut?: () => void;
  onImportLegacyData?: () => void;
  confirmedPreferences: TrainerMemoryRecord[];
  onboardingDone: boolean;
  cameraStatus: CameraStatus;
  cameraError: CameraErrorInfo | null;
  voiceStatus: VoiceConnectionState;
  voiceError: VoiceErrorInfo | null;
  serverHealth: ServerHealthStatus;
  checkingServerHealth: boolean;
  actionFeedback: string | null;
  actionError: string | null;
  onStartCamera: () => void;
  onStopCamera: () => void;
  onConnectVoice: () => void;
  onDisconnectVoice: () => void;
  onReconnectVoice: () => void;
  onRefreshServerHealth: () => void;
  onResetOnboardingFlag: () => void;
  onClearTrainerMemory: () => void;
  onNavigate: (path: string) => void;
}

/**
 * Pure presentational Stitch-aligned Settings & Privacy screen (`formos_settings_privacy`).
 * Summarizes local preferences, hardware connections, backend readiness, storage transparency,
 * and confirmed clear-memory controls without muting fakes, secret leaks, or auto permissions.
 */
export function SettingsView({
  authUser = null,
  signingOut = false,
  legacyDataSummary = null,
  onSignOut,
  onImportLegacyData,
  confirmedPreferences,
  onboardingDone,
  cameraStatus,
  cameraError,
  voiceStatus,
  voiceError,
  serverHealth,
  checkingServerHealth,
  actionFeedback,
  actionError,
  onStartCamera,
  onStopCamera,
  onConnectVoice,
  onDisconnectVoice,
  onReconnectVoice,
  onRefreshServerHealth,
  onResetOnboardingFlag,
  onClearTrainerMemory,
  onNavigate,
}: SettingsViewProps) {
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const isVoiceConnected =
    voiceStatus === 'connected' || voiceStatus === 'listening' || voiceStatus === 'speaking';
  const isVoiceBusy =
    voiceStatus === 'requesting_permission' ||
    voiceStatus === 'connecting' ||
    voiceStatus === 'reconnecting';

  const scopedKeyName = (
    domain: (typeof USER_DATA_DOMAIN)[keyof typeof USER_DATA_DOMAIN],
    legacyFallback: string,
  ) => (authUser?.id ? buildUserScopedStorageKey(authUser.id, domain) : legacyFallback);

  return (
    <div className="flex flex-col gap-6">
      <SectionHeader
        eyebrow="Account, preferences & privacy"
        title="Settings & Privacy"
        description={
          authUser
            ? `Signed in as ${authUser.fullName} (${authUser.email}) · user-scoped browser persistence and explicit hardware controls.`
            : `Local browser profile (${DEFAULT_LOCAL_PROFILE_ID}) · explicit hardware controls and local-first persistence transparency.`
        }
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('/diagnostics')}
            icon={<Terminal className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Technical Diagnostics
          </Button>
        }
      />

      {actionError && <ErrorState title="Settings action rejected" message={actionError} />}
      {actionFeedback && (
        <Card tone="low" padding="sm" className="border-primary/40 text-xs text-primary">
          {actionFeedback}
        </Card>
      )}

      {/* 0. Authenticated User Profile */}
      {authUser && (
        <Card tone="low" padding="lg" className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-primary/50 bg-primary-container font-display text-sm font-semibold text-primary">
              {authUser.initials}
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-medium text-on-surface">
                  {authUser.fullName}
                </h2>
                <Badge tone="success">Supabase Auth</Badge>
              </div>
              <p className="text-xs text-on-surface-variant">{authUser.email}</p>
              <p className="mt-0.5 text-[11px] text-muted">
                User ID: <code className="text-on-surface-variant">{authUser.id}</code>
              </p>
            </div>
          </div>

          {onSignOut && (
            <Button
              variant="secondary"
              size="sm"
              loading={signingOut}
              onClick={onSignOut}
              icon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Sign Out
            </Button>
          )}
        </Card>
      )}

      {/* 1. Profile & Trainer Memory Summary */}
      <Card tone="low" padding="lg" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 className="font-display text-lg font-medium text-on-surface">
              Local Profile &amp; Confirmed Preferences
            </h2>
            <Badge tone={onboardingDone ? 'success' : 'neutral'}>
              {onboardingDone ? 'Onboarding complete' : 'Setup optional'}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => onNavigate('/onboarding')}>
              {onboardingDone ? 'Re-run Setup' : 'Start Onboarding'}
            </Button>
            {onboardingDone && (
              <Button variant="ghost" size="sm" onClick={onResetOnboardingFlag}>
                Reset Setup Flag
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={() => onNavigate('/memory')}>
              Manage Memory ({confirmedPreferences.length}/7)
            </Button>
          </div>
        </div>

        {confirmedPreferences.length === 0 ? (
          <EmptyState
            title="No confirmed preferences stored yet"
            description="Complete onboarding or add preferences in Trainer Memory to personalize rest defaults and coaching tone."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {confirmedPreferences.map((pref) => (
              <div
                key={pref.id}
                className="rounded-[12px] border border-outline bg-surface p-3 text-xs"
              >
                <span className="text-[11px] text-muted">
                  {MEMORY_CATEGORY_LABELS[pref.category]}
                </span>
                <p className="mt-1 font-semibold text-on-surface">
                  {formatPreferenceValue(pref.category, pref.value)}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 2. Hardware & Backend Controls */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card tone="low" padding="lg" className="flex flex-col justify-between gap-4">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-primary" aria-hidden="true" />
                <h2 className="font-display text-lg font-medium text-on-surface">
                  Camera &amp; Computer Vision
                </h2>
              </div>
              <Badge
                tone={
                  cameraStatus === 'active'
                    ? 'success'
                    : cameraStatus === 'error'
                      ? 'error'
                      : 'neutral'
                }
              >
                {cameraStatus}
              </Badge>
            </div>
            <p className="text-xs text-on-surface-variant">
              MediaPipe Pose Landmarker runs locally in your browser. Video frames are never uploaded. Automatic tracking supports 10 bodyweight exercises.
            </p>
            {cameraError && <p className="text-xs text-error">{cameraError.message}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {cameraStatus === 'active' ? (
              <Button variant="secondary" size="sm" onClick={onStopCamera}>
                Stop Camera
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={onStartCamera}>
                Enable Camera
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/live')}>
              Open Live Camera View
            </Button>
          </div>
        </Card>

        <Card tone="low" padding="lg" className="flex flex-col justify-between gap-4">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mic className="h-4 w-4 text-primary" aria-hidden="true" />
                <h2 className="font-display text-lg font-medium text-on-surface">
                  Gemini Live Voice &amp; Backend
                </h2>
              </div>
              <Badge
                tone={
                  isVoiceConnected ? 'success' : voiceStatus === 'error' ? 'error' : 'neutral'
                }
              >
                {voiceStatus}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
              <Server className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              <span>
                Backend: <strong className="text-on-surface">{serverHealth.status}</strong> · Gemini credentials:{' '}
                <strong className="text-on-surface">
                  {serverHealth.geminiConfigured ? 'configured' : 'missing'}
                </strong>
              </span>
            </div>

            {voiceError && <p className="text-xs text-error">{voiceError.message}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isVoiceConnected ? (
              <>
                <Button variant="secondary" size="sm" onClick={onDisconnectVoice}>
                  Disconnect Voice
                </Button>
                <Button variant="ghost" size="sm" onClick={onReconnectVoice}>
                  Reconnect
                </Button>
              </>
            ) : (
              <Button
                variant="primary"
                size="sm"
                loading={isVoiceBusy}
                disabled={serverHealth.status === 'unreachable'}
                onClick={onConnectVoice}
              >
                Connect Voice
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              loading={checkingServerHealth}
              onClick={onRefreshServerHealth}
              icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Recheck Backend
            </Button>
          </div>
        </Card>
      </div>

      {/* 3. Local Persistence Transparency & Clear Memory */}
      <Card tone="low" padding="lg" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-success" aria-hidden="true" />
            <h2 className="font-display text-lg font-medium text-on-surface">
              Local Persistence &amp; Privacy Controls
            </h2>
          </div>
          <Button
            variant="danger"
            size="sm"
            disabled={confirmedPreferences.length === 0}
            onClick={() => setConfirmClearOpen(true)}
            icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Clear Trainer Memory
          </Button>
        </div>

        <p className="text-xs text-on-surface-variant">
          {authUser
            ? 'FORMOS isolates local workout sessions, adaptive recommendations, and trainer preferences under your Supabase user ID in browser localStorage. Clearing trainer memory removes stored preferences only while preserving workout history and personal records.'
            : 'FORMOS stores profile data strictly in browser localStorage. Clearing trainer memory removes stored preferences only while preserving your completed workout history, personal records, and recommendation audit log.'}
        </p>

        {authUser && (
          <p className="rounded-[12px] border border-outline bg-surface px-3 py-2 text-[11px] text-muted">
            <User className="mr-1.5 inline h-3 w-3 text-primary" aria-hidden="true" />
            Account isolation note: User-scoped browser storage prevents accidental local data mixing between signed-in profiles on this device, and is not a substitute for server-side database authorization or Row Level Security.
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[
            {
              key: scopedKeyName(USER_DATA_DOMAIN.workoutSessions, 'formos.workout_sessions.v1'),
              desc: 'Completed, incomplete, and cancelled workout records + verification outcomes.',
            },
            {
              key: scopedKeyName(USER_DATA_DOMAIN.recommendations, 'formos.recommendations.v1'),
              desc: 'Adaptive progression suggestions, approvals, dismissals, and supersession history.',
            },
            {
              key: scopedKeyName(USER_DATA_DOMAIN.trainerMemory, 'formos.trainer_memory.v1'),
              desc: 'Confirmed preferences across 7 validated trainer memory categories.',
            },
            {
              key: scopedKeyName(USER_DATA_DOMAIN.onboardingCompleted, 'formos.onboarding_completed.v1'),
              desc: 'Account-scoped onboarding completion flag for routing between sign-in and dashboard.',
            },
          ].map((item) => (
            <div
              key={item.key}
              className="flex items-start gap-2.5 rounded-[12px] border border-outline bg-surface p-3 text-xs"
            >
              <Database className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0">
                <code className="break-all text-[11px] font-semibold text-on-surface">{item.key}</code>
                <p className="mt-1 text-[11px] text-on-surface-variant">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>

        {authUser && legacyDataSummary?.hasLegacyData && onImportLegacyData && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-warning/40 bg-warning/10 p-3.5 text-xs">
            <div className="flex flex-col gap-1">
              <span className="font-semibold text-warning">
                Legacy pre-login browser records detected
              </span>
              <span className="text-on-surface-variant">
                Found {legacyDataSummary.workoutSessionCount} workout(s),{' '}
                {legacyDataSummary.trainerMemoryCount} trainer preference(s), and{' '}
                {legacyDataSummary.recommendationCount} recommendation(s) in anonymous storage. Legacy records remain separated until you authorize import.
              </span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={onImportLegacyData}
              icon={<Upload className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Import Into My Account
            </Button>
          </div>
        )}
      </Card>

      <ConfirmationDialog
        open={confirmClearOpen}
        title="Clear all confirmed trainer preferences?"
        message="This removes stored trainer memory preferences in this browser profile. Your workout sessions, personal records, and recommendation history will stay intact."
        confirmLabel="Clear Trainer Memory"
        cancelLabel="Keep Memory"
        destructive
        onConfirm={() => {
          setConfirmClearOpen(false);
          onClearTrainerMemory();
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}

/** Connected Settings & Privacy page wired to AuthProvider, AppRuntimeProvider, and Zustand trainer memory. */
export function SettingsPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { user, signingOut, requestLogout } = useAuth();
  const { camera, voice, serverHealth, checkingServerHealth, refreshServerHealth } = useAppRuntime();
  const trainerMemoryRecords = useAppStore((s) => s.trainerMemoryRecords);
  const memoryRevision = useAppStore((s) => s.memoryRevision);
  const switchUserAccountScope = useAppStore((s) => s.switchUserAccountScope);

  const [onboardingDone, setOnboardingDoneState] = useState(() =>
    isOnboardingCompleted(user?.id),
  );
  const [legacySummary, setLegacySummary] = useState(() => inspectLegacyAnonymousData());
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const confirmedPreferences = useMemo(() => {
    void memoryRevision;
    return getConfirmedPreferences(trainerMemoryRecords);
  }, [trainerMemoryRecords, memoryRevision]);

  const handleClearMemory = () => {
    setActionError(null);
    const res = runManualClearPreferences();
    if (!res.ok) {
      setActionError(res.error);
      return;
    }
    setActionFeedback('Trainer memory cleared. Workout history and recommendations preserved.');
  };

  const handleResetOnboarding = () => {
    setOnboardingCompleted(false, user?.id);
    setOnboardingDoneState(false);
    setActionFeedback('Onboarding flag reset for this account.');
  };

  const handleImportLegacyData = () => {
    if (!user?.id) return;
    setActionError(null);
    const res = importLegacyAnonymousDataForUser(user.id, { clearLegacyAfterImport: false });
    if (!res.ok) {
      setActionError(res.message);
      return;
    }
    switchUserAccountScope(user.id);
    setLegacySummary(inspectLegacyAnonymousData());
    setActionFeedback(res.message);
  };

  return (
    <SettingsView
      authUser={user}
      signingOut={signingOut}
      legacyDataSummary={legacySummary}
      onSignOut={() => {
        void requestLogout();
      }}
      onImportLegacyData={handleImportLegacyData}
      confirmedPreferences={confirmedPreferences}
      onboardingDone={onboardingDone}
      cameraStatus={camera.cameraStatus}
      cameraError={camera.cameraError}
      voiceStatus={voice.voiceStatus}
      voiceError={voice.voiceError}
      serverHealth={serverHealth}
      checkingServerHealth={checkingServerHealth}
      actionFeedback={actionFeedback}
      actionError={actionError}
      onStartCamera={() => {
        void camera.startCamera();
      }}
      onStopCamera={() => {
        camera.stopCamera();
      }}
      onConnectVoice={() => {
        void voice.connect();
      }}
      onDisconnectVoice={() => {
        void voice.disconnect();
      }}
      onReconnectVoice={() => {
        void voice.reconnect();
      }}
      onRefreshServerHealth={() => {
        void refreshServerHealth();
      }}
      onResetOnboardingFlag={handleResetOnboarding}
      onClearTrainerMemory={handleClearMemory}
      onNavigate={onNavigate}
    />
  );
}
