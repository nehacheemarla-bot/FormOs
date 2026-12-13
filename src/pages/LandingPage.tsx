import { useContext } from 'react';
import {
  Activity,
  ArrowRight,
  Brain,
  Camera,
  CheckCircle2,
  Compass,
  LogIn,
  Mic,
  Play,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { AuthContext } from '../features/auth/AuthProvider';
import { defaultWorkoutStorage } from '../services/workoutStorage';
import type { WorkoutStatus } from '../types/contracts';
import { useAppStore } from '../stores/appStore';
import { Badge, BrandLogo, Button, Card } from '../components/ui';
import { TrainerOrb } from '../components/voice/TrainerOrb';
import { isOnboardingCompleted } from './OnboardingPage';

export interface LandingViewProps {
  authenticated?: boolean;
  userDisplayName?: string | null;
  returningUser: boolean;
  workoutStatus: WorkoutStatus;
  completedSessionCount: number;
  onStartTraining: () => void;
  onExploreOverview: () => void;
  onResumeWorkout: () => void;
  onSignIn?: () => void;
  onRegister?: () => void;
}

const INTELLIGENCE_LOOP_STEPS = [
  'Observe',
  'Understand',
  'Coach',
  'Measure',
  'Verify',
  'Remember',
  'Adapt',
] as const;

const THREE_PILLARS = [
  {
    icon: Camera,
    title: 'See your movement',
    description:
      'Local MediaPipe pose estimation tracks skeletal landmarks across 10 exercises in real time, measuring angles, repetitions, hold time, and tempo inside your browser.',
  },
  {
    icon: Mic,
    title: 'Understand your voice',
    description:
      'Bidirectional Gemini Live conversation lets you start, pause, rest, inspect records, and confirm memory or target changes through validated tools.',
  },
  {
    icon: Compass,
    title: 'Adapt to your progress',
    description:
      'Deterministic coaching verification, training profile history, and confidence-gated progression recommendations evolve transparently across sessions.',
  },
];

const CORE_CAPABILITIES = [
  {
    title: 'Local Computer Vision',
    detail:
      'Runs client-side in your browser via WASM to track 10 bodyweight exercises without uploading video frames.',
  },
  {
    title: 'Conversational AI Trainer',
    detail:
      'Connects on demand over the local backend voice proxy; never records audio until you choose to connect.',
  },
  {
    title: 'Real-Time Deterministic Coaching',
    detail:
      'Prioritizes form, tempo, and tracking alerts with duplicate suppression and configurable cooldowns.',
  },
  {
    title: 'Coaching Verification Engine',
    detail:
      'Compares three valid baseline repetitions before an eligible tempo cue against three comparable repetitions afterward.',
  },
  {
    title: 'Adaptive Recommendations',
    detail:
      'Proposes conservative target updates gated by workout-active locks, insufficient-data protection, and user approval.',
  },
  {
    title: 'Persistent Trainer Memory',
    detail:
      'Stores explicitly confirmed preferences locally across seven schema-validated categories.',
  },
];

/**
 * Pure presentational Stitch-aligned Landing Page (`formos_landing_page`).
 * Never auto-activates camera or microphone, never interrupts an active workout,
 * and avoids unverified medical or multi-exercise claims.
 */
export function LandingView({
  authenticated,
  userDisplayName = null,
  returningUser,
  workoutStatus,
  completedSessionCount,
  onStartTraining,
  onExploreOverview,
  onResumeWorkout,
  onSignIn,
  onRegister,
}: LandingViewProps) {
  const isSignedInView = authenticated ?? true;
  const hasInterruptedWorkout =
    isSignedInView &&
    (workoutStatus === 'active' || workoutStatus === 'paused' || workoutStatus === 'resting');

  return (
    <div className="min-h-screen bg-background text-on-surface">
      {/* Top Navigation Header */}
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-6 sm:px-8">
        <div className="flex items-center gap-3">
          <BrandLogo />
          <Badge tone="neutral">Local-First Training Studio</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {hasInterruptedWorkout && (
            <Button
              variant="secondary"
              size="sm"
              className="border-warning/50 text-warning"
              onClick={onResumeWorkout}
              icon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Return to Workout ({workoutStatus})
            </Button>
          )}
          {authenticated ? (
            <>
              <Button variant="ghost" size="sm" onClick={onExploreOverview}>
                Open Dashboard
              </Button>
              <Button variant="primary" size="sm" onClick={onStartTraining}>
                <span>{returningUser ? 'Continue Training' : 'Complete Setup'}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={onSignIn ?? onExploreOverview}
                icon={<LogIn className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Sign In
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={onRegister ?? onStartTraining}
                icon={<UserPlus className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Create Account
              </Button>
            </>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-col gap-16 px-5 pt-6 pb-20 sm:px-8">
        {/* Hero Section */}
        <section className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="flex flex-col gap-6 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="primary" dot>
                Multi-Exercise Vision Intelligence
              </Badge>
              {completedSessionCount > 0 && (
                <Badge tone="success">
                  {completedSessionCount} local session{completedSessionCount === 1 ? '' : 's'} saved
                </Badge>
              )}
            </div>

            <div className="flex flex-col gap-3">
              <h1 className="font-display text-4xl leading-[1.08] font-medium tracking-tight text-on-surface sm:text-5xl lg:text-[54px]">
                Your form. Your progress. Your trainer.
              </h1>
              <p className="max-w-2xl text-base leading-relaxed text-on-surface-variant sm:text-lg">
                FORMOS unites real-time browser pose estimation, deterministic coaching verification, and Gemini Live voice control into one disciplined training workspace.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="primary"
                size="lg"
                onClick={authenticated ? onStartTraining : (onRegister ?? onStartTraining)}
              >
                <span>
                  {authenticated
                    ? returningUser
                      ? 'Continue to Overview'
                      : 'Start Onboarding'
                    : 'Get Started'}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                variant="secondary"
                size="lg"
                onClick={authenticated ? onExploreOverview : (onSignIn ?? onExploreOverview)}
              >
                {authenticated ? 'Explore FORMOS' : 'Sign In'}
              </Button>
            </div>

            <p className="text-xs text-muted">
              {authenticated && userDisplayName
                ? `Signed in as ${userDisplayName}. Camera and microphone remain inactive until you start a session.`
                : 'Sign in with your Supabase account to access your private studio. Camera and microphone never auto-activate.'}
            </p>
          </div>

          <Card
            tone="low"
            padding="lg"
            className="flex flex-col items-center gap-5 border-outline-strong lg:col-span-5"
          >
            <TrainerOrb
              voiceStatus="disconnected"
              agentActivity="idle"
              workoutStatus="idle"
              size="lg"
            />
            <div className="w-full rounded-[14px] border border-outline bg-surface p-4 text-left">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-on-surface">Observational Pipeline</span>
                <span className="text-primary">Deterministic Core</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-on-surface-variant">
                Every repetition, knee angle, tempo change, and recommendation decision is calculated deterministically before the AI explains or confirms it.
              </p>
            </div>
          </Card>
        </section>

        {/* Three Primary Pillars */}
        <section className="flex flex-col gap-6">
          <div>
            <p className="text-xs font-semibold tracking-wide text-primary uppercase">
              Three unified systems
            </p>
            <h2 className="mt-1 font-display text-2xl font-medium text-on-surface sm:text-3xl">
              Engineered for measurable movement
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {THREE_PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <Card key={pillar.title} tone="low" padding="lg" className="flex flex-col gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full border border-outline bg-surface-elevated text-primary">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="font-display text-lg font-medium text-on-surface">
                    {pillar.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-on-surface-variant">
                    {pillar.description}
                  </p>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Intelligence Loop */}
        <section>
          <Card tone="default" padding="lg" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-primary" aria-hidden="true" />
                <h2 className="font-display text-lg font-medium text-on-surface">
                  The FORMOS Intelligence Loop
                </h2>
              </div>
              <Badge tone="neutral">End-to-end deterministic trace</Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {INTELLIGENCE_LOOP_STEPS.map((label, idx) => (
                <div key={label} className="flex items-center gap-2">
                  <span className="rounded-full border border-outline bg-surface-low px-3.5 py-1.5 text-xs font-semibold text-on-surface">
                    {idx + 1}. {label}
                  </span>
                  {idx < INTELLIGENCE_LOOP_STEPS.length - 1 && (
                    <span className="text-xs text-muted" aria-hidden="true">
                      →
                    </span>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </section>

        {/* Six Core Feature Modules */}
        <section className="flex flex-col gap-6">
          <div>
            <p className="text-xs font-semibold tracking-wide text-primary uppercase">
              Verified capabilities
            </p>
            <h2 className="mt-1 font-display text-2xl font-medium text-on-surface sm:text-3xl">
              What runs in your browser today
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CORE_CAPABILITIES.map((cap) => (
              <Card key={cap.title} tone="low" padding="md" className="flex flex-col gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-on-surface">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{cap.title}</span>
                </div>
                <p className="text-xs leading-relaxed text-on-surface-variant">{cap.detail}</p>
              </Card>
            ))}
          </div>
        </section>

        {/* Privacy & Scope Disclosure */}
        <footer className="rounded-[20px] border border-outline bg-surface-low p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
              <div className="flex flex-col gap-1 text-xs text-on-surface-variant">
                <p className="font-semibold text-on-surface">
                  Local storage privacy &amp; honest capability scope
                </p>
                <p>
                  Workout sessions, recommendations, and trainer preferences stay in this browser&apos;s{' '}
                  <code>localStorage</code>. Automatic vision tracks 10 supported bodyweight exercises; FORMOS is a fitness coaching tool, not a medical device.
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Button variant="secondary" size="sm" onClick={onStartTraining}>
                {returningUser ? 'Open Dashboard' : 'Personalize Setup'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={onExploreOverview}
                icon={<Brain className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Overview
              </Button>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}

/**
 * Connected Landing Page checking auth & user onboarding status without
 * touching camera/microphone permissions or mounting AppRuntimeProvider for unauthenticated visitors.
 */
export function LandingPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const auth = useContext(AuthContext);
  const isAuthenticated = auth?.status === 'authenticated' && Boolean(auth.user);
  const workoutStatus = useAppStore((s) => s.workout.status);
  const lastSavedSessionId = useAppStore((s) => s.lastSavedSessionId);
  void lastSavedSessionId;

  const completedSessionCount = isAuthenticated
    ? defaultWorkoutStorage.loadSessions().filter((s) => s.status === 'completed').length
    : 0;
  const returningUser =
    isAuthenticated && auth?.user ? isOnboardingCompleted(auth.user.id) : false;

  return (
    <LandingView
      authenticated={isAuthenticated}
      userDisplayName={auth?.user?.fullName ?? null}
      returningUser={returningUser}
      workoutStatus={workoutStatus}
      completedSessionCount={completedSessionCount}
      onStartTraining={() =>
        onNavigate(
          isAuthenticated ? (returningUser ? '/overview' : '/onboarding') : '/register',
        )
      }
      onExploreOverview={() =>
        onNavigate(isAuthenticated ? '/overview' : '/login?redirect=%2Foverview')
      }
      onResumeWorkout={() => onNavigate(workoutStatus === 'resting' ? '/rest' : '/live')}
      onSignIn={() => onNavigate('/login')}
      onRegister={() => onNavigate('/register')}
    />
  );
}
