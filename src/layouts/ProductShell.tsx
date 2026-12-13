import { useContext, useState, type ReactNode } from 'react';
import {
  Activity,
  Award,
  Brain,
  CheckCircle2,
  Compass,
  Dumbbell,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic,
  Play,
  Settings,
  Terminal,
  TrendingUp,
  X,
} from 'lucide-react';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import type { AppRouteId } from '../app/router';
import { getConfirmedPreference } from '../engines/trainerMemoryEngine';
import { AuthContext } from '../features/auth/AuthProvider';
import { useAppStore } from '../stores/appStore';
import { BrandLogo, IconButton, NavigationItem } from '../components/ui';
import { GlobalConfirmationBanner } from '../components/voice/GlobalConfirmationBanner';
import { GlobalConnectionStatus } from '../components/voice/GlobalConnectionStatus';

interface SidebarNavItem {
  routeId: AppRouteId;
  path: string;
  label: string;
  icon: ReactNode;
  badge?: string;
}

const PRIMARY_NAV: SidebarNavItem[] = [
  {
    routeId: 'overview',
    path: '/overview',
    label: 'Overview',
    icon: <LayoutDashboard className="h-4 w-4" />,
  },
  {
    routeId: 'trainer',
    path: '/trainer',
    label: 'AI Trainer',
    icon: <Mic className="h-4 w-4" />,
  },
  {
    routeId: 'live',
    path: '/live',
    label: 'Live Session',
    icon: <Play className="h-4 w-4" />,
  },
  {
    routeId: 'adaptive_coaching',
    path: '/coaching/adaptive',
    label: 'Adaptive Coaching',
    icon: <Compass className="h-4 w-4" />,
  },
  {
    routeId: 'coaching_verification',
    path: '/coaching/verification',
    label: 'Verification',
    icon: <CheckCircle2 className="h-4 w-4" />,
  },
  {
    routeId: 'memory',
    path: '/memory',
    label: 'Trainer Memory',
    icon: <Brain className="h-4 w-4" />,
  },
  {
    routeId: 'workouts',
    path: '/workouts',
    label: 'Workouts',
    icon: <Dumbbell className="h-4 w-4" />,
  },
  {
    routeId: 'progress',
    path: '/progress',
    label: 'Progress',
    icon: <TrendingUp className="h-4 w-4" />,
  },
  {
    routeId: 'records',
    path: '/records',
    label: 'Personal Records',
    icon: <Award className="h-4 w-4" />,
  },
  {
    routeId: 'history',
    path: '/history',
    label: 'History',
    icon: <History className="h-4 w-4" />,
  },
  {
    routeId: 'settings',
    path: '/settings',
    label: 'Settings',
    icon: <Settings className="h-4 w-4" />,
  },
];

export interface ProductShellProps {
  activeRouteId: AppRouteId;
  onNavigate: (path: string) => void;
  children: ReactNode;
}

/**
 * Shared FORMOS desktop sidebar shell & responsive navigation wrapper aligned with Stitch Overview.
 * Renders GlobalConnectionStatus and GlobalConfirmationBanner persistently across all views.
 */
export function ProductShell({
  activeRouteId,
  onNavigate,
  children,
}: ProductShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { voice } = useAppRuntime();
  const auth = useContext(AuthContext);
  const trainerMemoryRecords = useAppStore((s) => s.trainerMemoryRecords);

  const goalPref = getConfirmedPreference(trainerMemoryRecords, 'fitness_goal');
  const voiceDotColor =
    voice.voiceStatus === 'listening' || voice.voiceStatus === 'connected'
      ? 'bg-primary'
      : voice.voiceStatus === 'speaking'
        ? 'bg-success'
        : voice.voiceStatus === 'error'
          ? 'bg-error'
          : 'bg-muted';

  const voiceShortLabel =
    voice.voiceStatus === 'disconnected'
      ? 'Voice disconnected'
      : voice.voiceStatus === 'listening'
        ? 'Listening'
        : voice.voiceStatus === 'speaking'
          ? 'Speaking'
          : voice.voiceStatus === 'connected'
            ? 'Connected'
            : voice.voiceStatus === 'error'
              ? 'Connection error'
              : 'Connecting...';

  function handleSelectRoute(path: string) {
    setMobileMenuOpen(false);
    onNavigate(path);
  }

  const sidebarInner = (
    <div className="flex h-full flex-col justify-between gap-6">
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between px-2">
          <a
            href="/overview"
            onClick={(e) => {
              e.preventDefault();
              handleSelectRoute('/overview');
            }}
            className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <BrandLogo />
          </a>
          <IconButton
            label="Close navigation"
            size="sm"
            variant="ghost"
            className="lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          >
            <X className="h-4 w-4" />
          </IconButton>
        </div>

        <nav aria-label="Primary application navigation" className="flex flex-col gap-1">
          {PRIMARY_NAV.map((item) => (
            <NavigationItem
              key={item.routeId}
              href={item.path}
              label={item.label}
              icon={item.icon}
              badge={item.badge}
              active={activeRouteId === item.routeId}
              onSelect={() => handleSelectRoute(item.path)}
            />
          ))}
        </nav>

        <div className="border-t border-outline-variant pt-3">
          <NavigationItem
            href="/diagnostics"
            label="Technical Diagnostics"
            icon={<Terminal className="h-4 w-4" />}
            active={activeRouteId === 'diagnostics'}
            onSelect={() => handleSelectRoute('/diagnostics')}
          />
        </div>

        <button
          type="button"
          onClick={() => handleSelectRoute('/trainer')}
          className="flex items-center gap-3 rounded-[16px] border border-outline bg-surface p-3 text-left transition-colors duration-120 ease-out hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary/50 bg-primary-container">
            <span className={`h-2.5 w-2.5 rounded-full ${voiceDotColor}`} aria-hidden="true" />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-xs font-semibold text-on-surface">Talk to trainer</span>
            <span className="truncate text-xs text-primary">{voiceShortLabel}</span>
          </span>
        </button>
      </div>

      <div className="flex flex-col gap-3 border-t border-outline-variant pt-4">
        <GlobalConnectionStatus />

        <div className="flex items-center justify-between gap-2 rounded-[14px] border border-outline bg-surface px-3 py-2.5">
          {auth?.user ? (
            <>
              <button
                type="button"
                onClick={() => handleSelectRoute('/settings')}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-primary-container text-xs font-semibold text-primary">
                  {auth.user.initials}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-on-surface">
                    {auth.user.fullName}
                  </p>
                  <p className="truncate text-[11px] text-muted">{auth.user.email}</p>
                </div>
              </button>
              <IconButton
                label="Sign out"
                size="sm"
                variant="ghost"
                disabled={auth.signingOut}
                onClick={() => {
                  void auth.requestLogout();
                }}
              >
                <LogOut className="h-3.5 w-3.5" />
              </IconButton>
            </>
          ) : (
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-primary">
                <Activity className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-on-surface">Local Profile</p>
                <p className="truncate text-[11px] text-muted">
                  {goalPref ? `Goal: ${String(goalPref.value).replace(/_/g, ' ')}` : 'Browser storage only'}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full flex-col bg-surface text-on-surface lg:flex-row">
      {/* Compact Header below 1024px */}
      <header className="flex items-center justify-between border-b border-outline bg-surface-container-low px-5 py-3.5 lg:hidden">
        <a
          href="/overview"
          onClick={(e) => {
            e.preventDefault();
            handleSelectRoute('/overview');
          }}
        >
          <BrandLogo compact />
        </a>
        <div className="flex items-center gap-2">
          <IconButton
            label="Toggle navigation"
            size="sm"
            variant="secondary"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </IconButton>
        </div>
      </header>

      {/* Mobile slide-over / collapsible drawer */}
      {mobileMenuOpen && (
        <aside
          aria-label="Mobile navigation drawer"
          className="border-b border-outline bg-surface-container-low p-5 lg:hidden"
        >
          {sidebarInner}
        </aside>
      )}

      {/* Fixed 256px Desktop Sidebar */}
      <aside
        aria-label="Sidebar"
        className="formos-scroll hidden shrink-0 border-r border-outline bg-surface-container-low p-5 lg:sticky lg:top-0 lg:flex lg:max-h-screen lg:w-64 lg:flex-col lg:overflow-y-auto"
      >
        {sidebarInner}
      </aside>

      {/* Main Content Region */}
      <main className="min-w-0 flex-1 overflow-x-hidden">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-6 lg:px-10 lg:py-8">
          <GlobalConfirmationBanner />
          {children}
        </div>
      </main>
    </div>
  );
}
