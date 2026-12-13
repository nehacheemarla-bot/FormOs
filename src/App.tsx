import { AppRuntimeProvider } from './app/AppRuntimeProvider';
import { isPublicRoute, useAppRouter, type RouteMatch } from './app/router';
import { RouteErrorBoundary } from './components/ui';
import { AuthProvider } from './features/auth/AuthProvider';
import type { AuthServiceAdapter, AuthSessionSnapshot } from './features/auth/authTypes';
import { ProtectedRoute } from './features/auth/ProtectedRoute';
import { Phase0StatusView } from './features/diagnostics/Phase0StatusView';
import { ProductShell } from './layouts/ProductShell';
import { useAppStore } from './stores/appStore';
import { AdaptiveCoachingPage } from './pages/AdaptiveCoachingPage';
import { AITrainerPage } from './pages/AITrainerPage';
import { AuthCallbackPage } from './pages/AuthCallbackPage';
import { CoachingVerificationPage } from './pages/CoachingVerificationPage';
import { DatasetCollectorPage } from './pages/DatasetCollectorPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { LandingPage } from './pages/LandingPage';
import { LiveSessionPage } from './pages/LiveSessionPage';
import { LoginPage } from './pages/LoginPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { OverviewPage } from './pages/OverviewPage';
import { PersonalRecordsPage } from './pages/PersonalRecordsPage';
import { ProgressPage } from './pages/ProgressPage';
import { RegisterPage } from './pages/RegisterPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { RestRecoveryPage } from './pages/RestRecoveryPage';
import { SettingsPage } from './pages/SettingsPage';
import { TrainerMemoryPage } from './pages/TrainerMemoryPage';
import { UnavailableRoutePage } from './pages/UnavailableRoutePage';
import { WorkoutHistoryPage } from './pages/WorkoutHistoryPage';
import { WorkoutPlannerPage } from './pages/WorkoutPlannerPage';
import { WorkoutReportPage } from './pages/WorkoutReportPage';

export interface AppShellViewProps {
  route: RouteMatch;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

/**
 * Pure protected-workspace route switcher rendered strictly inside ProtectedRoute + AppRuntimeProvider.
 */
export function AppShellRouter({ route, onNavigate }: AppShellViewProps) {
  const workoutStatus = useAppStore((s) => s.workout.status);
  const routeKey = `${route.pathname}${route.search}`;

  if (route.routeId === 'landing') {
    return (
      <RouteErrorBoundary routeKey={routeKey} workoutStatus={workoutStatus} onNavigate={onNavigate}>
        <LandingPage onNavigate={onNavigate} />
      </RouteErrorBoundary>
    );
  }
  if (route.routeId === 'onboarding') {
    return (
      <RouteErrorBoundary routeKey={routeKey} workoutStatus={workoutStatus} onNavigate={onNavigate}>
        <OnboardingPage onNavigate={onNavigate} />
      </RouteErrorBoundary>
    );
  }
  if (route.routeId === 'live') {
    return (
      <RouteErrorBoundary routeKey={routeKey} workoutStatus={workoutStatus} onNavigate={onNavigate}>
        <LiveSessionPage
          requestedExerciseId={route.query.exercise}
          onNavigate={onNavigate}
        />
      </RouteErrorBoundary>
    );
  }
  if (route.routeId === 'rest') {
    return (
      <RouteErrorBoundary routeKey={routeKey} workoutStatus={workoutStatus} onNavigate={onNavigate}>
        <RestRecoveryPage onNavigate={onNavigate} />
      </RouteErrorBoundary>
    );
  }

  let content;
  if (route.routeId === 'overview') {
    content = <OverviewPage onNavigate={onNavigate} />;
  } else if (route.routeId === 'trainer') {
    content = <AITrainerPage onNavigate={onNavigate} />;
  } else if (route.routeId === 'workouts') {
    content = <WorkoutPlannerPage onNavigate={onNavigate} />;
  } else if (route.routeId === 'report') {
    content = (
      <WorkoutReportPage
        requestedSessionId={route.query.sessionId}
        onNavigate={onNavigate}
      />
    );
  } else if (route.routeId === 'progress') {
    content = <ProgressPage onNavigate={onNavigate} />;
  } else if (route.routeId === 'records') {
    content = <PersonalRecordsPage onNavigate={onNavigate} />;
  } else if (route.routeId === 'history') {
    content = <WorkoutHistoryPage onNavigate={onNavigate} />;
  } else if (route.routeId === 'adaptive_coaching') {
    content = <AdaptiveCoachingPage onNavigate={onNavigate} />;
  } else if (route.routeId === 'coaching_verification') {
    content = <CoachingVerificationPage onNavigate={onNavigate} />;
  } else if (route.routeId === 'memory') {
    content = <TrainerMemoryPage onNavigate={onNavigate} />;
  } else if (route.routeId === 'settings') {
    content = <SettingsPage onNavigate={onNavigate} />;
  } else if (route.routeId === 'diagnostics') {
    content = <Phase0StatusView />;
  } else if (route.routeId === 'dataset_collector') {
    content = <DatasetCollectorPage onNavigate={onNavigate} />;
  } else {
    content = <UnavailableRoutePage route={route} onNavigate={onNavigate} />;
  }

  return (
    <ProductShell activeRouteId={route.routeId} onNavigate={onNavigate}>
      <RouteErrorBoundary routeKey={routeKey} workoutStatus={workoutStatus} onNavigate={onNavigate}>
        {content}
      </RouteErrorBoundary>
    </ProductShell>
  );
}

export interface AppProps {
  initialPath?: string;
  authService?: AuthServiceAdapter;
  initialAuthSnapshot?: AuthSessionSnapshot;
}

function PublicRouteRenderer({
  route,
  onNavigate,
}: {
  route: RouteMatch;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}) {
  if (route.routeId === 'landing') {
    return <LandingPage onNavigate={onNavigate} />;
  }
  if (route.routeId === 'login') {
    return <LoginPage redirectParam={route.query.redirect} onNavigate={onNavigate} />;
  }
  if (route.routeId === 'register') {
    return <RegisterPage onNavigate={onNavigate} />;
  }
  if (route.routeId === 'forgot_password') {
    return <ForgotPasswordPage onNavigate={onNavigate} />;
  }
  if (route.routeId === 'reset_password') {
    return <ResetPasswordPage onNavigate={onNavigate} />;
  }
  if (route.routeId === 'auth_callback') {
    return <AuthCallbackPage query={route.query} onNavigate={onNavigate} />;
  }
  return <UnavailableRoutePage route={route} onNavigate={onNavigate} />;
}

export function App({
  initialPath,
  authService,
  initialAuthSnapshot,
}: AppProps) {
  const { route, navigate } = useAppRouter(initialPath);
  const fullPath = `${route.pathname}${route.search}`;

  return (
    <AuthProvider
      authService={authService}
      initialSnapshot={initialAuthSnapshot}
      onNavigate={navigate}
    >
      {isPublicRoute(route.routeId) ? (
        <PublicRouteRenderer route={route} onNavigate={navigate} />
      ) : route.routeId === 'unknown' ? (
        <div className="min-h-screen bg-surface p-6 text-on-surface">
          <div className="mx-auto max-w-2xl">
            <UnavailableRoutePage route={route} onNavigate={navigate} />
          </div>
        </div>
      ) : (
        <ProtectedRoute currentPath={fullPath} onNavigate={navigate}>
          <AppRuntimeProvider>
            <AppShellRouter route={route} onNavigate={navigate} />
          </AppRuntimeProvider>
        </ProtectedRoute>
      )}
    </AuthProvider>
  );
}

export default App;
