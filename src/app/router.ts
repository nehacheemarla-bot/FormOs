import { useCallback, useEffect, useState } from 'react';

export type AppRouteId =
  | 'landing'
  | 'login'
  | 'register'
  | 'forgot_password'
  | 'reset_password'
  | 'auth_callback'
  | 'overview'
  | 'trainer'
  | 'workouts'
  | 'progress'
  | 'records'
  | 'history'
  | 'memory'
  | 'settings'
  | 'diagnostics'
  | 'dataset_collector'
  | 'onboarding'
  | 'live'
  | 'rest'
  | 'report'
  | 'adaptive_coaching'
  | 'coaching_verification'
  | 'unknown';

export interface RouteMatch {
  routeId: AppRouteId;
  pathname: string;
  search: string;
  query: Record<string, string>;
  implementedInPhase4B: boolean;
  implemented: boolean;
  title: string;
}

const ROUTE_TABLE: Record<string, Omit<RouteMatch, 'pathname' | 'search' | 'query'>> = {
  '/': {
    routeId: 'landing',
    implementedInPhase4B: true,
    implemented: true,
    title: 'formos. — Welcome',
  },
  '/login': {
    routeId: 'login',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Sign In — formos.',
  },
  '/register': {
    routeId: 'register',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Create Account — formos.',
  },
  '/forgot-password': {
    routeId: 'forgot_password',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Forgot Password — formos.',
  },
  '/reset-password': {
    routeId: 'reset_password',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Reset Password — formos.',
  },
  '/auth/callback': {
    routeId: 'auth_callback',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Completing Sign-In — formos.',
  },
  '/overview': {
    routeId: 'overview',
    implementedInPhase4B: true,
    implemented: true,
    title: 'Overview',
  },
  '/diagnostics': {
    routeId: 'diagnostics',
    implementedInPhase4B: true,
    implemented: true,
    title: 'Technical Diagnostics',
  },
  '/diagnostics/dataset': {
    routeId: 'dataset_collector',
    implementedInPhase4B: false,
    implemented: true,
    title: 'ML Dataset Collector (Developer)',
  },
  '/trainer': {
    routeId: 'trainer',
    implementedInPhase4B: false,
    implemented: true,
    title: 'AI Trainer',
  },
  '/workouts': {
    routeId: 'workouts',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Workouts',
  },
  '/progress': {
    routeId: 'progress',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Progress',
  },
  '/records': {
    routeId: 'records',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Personal Records',
  },
  '/history': {
    routeId: 'history',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Workout History',
  },
  '/memory': {
    routeId: 'memory',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Trainer Memory',
  },
  '/settings': {
    routeId: 'settings',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Settings & Privacy',
  },
  '/onboarding': {
    routeId: 'onboarding',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Personalized Onboarding',
  },
  '/live': {
    routeId: 'live',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Live Session',
  },
  '/rest': {
    routeId: 'rest',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Rest & Recovery',
  },
  '/report': {
    routeId: 'report',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Workout Completion Report',
  },
  '/coaching/adaptive': {
    routeId: 'adaptive_coaching',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Adaptive Coaching',
  },
  '/coaching/verification': {
    routeId: 'coaching_verification',
    implementedInPhase4B: false,
    implemented: true,
    title: 'Coaching Verification',
  },
};

export function normalizePathname(rawPath: string): string {
  const withoutQuery = rawPath.split('?')[0]?.split('#')[0] ?? '/';
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || '/';
}

export function extractSearchString(rawPath: string): string {
  const noHash = rawPath.split('#')[0] ?? '';
  const qIndex = noHash.indexOf('?');
  if (qIndex < 0) return '';
  return noHash.slice(qIndex);
}

export function parseQueryParams(search: string): Record<string, string> {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const out: Record<string, string> = {};
  params.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

export function normalizeRouteUrl(rawPath: string): string {
  const pathname = normalizePathname(rawPath);
  const search = extractSearchString(rawPath);
  return `${pathname}${search}`;
}

export const PUBLIC_ROUTE_IDS = new Set<AppRouteId>([
  'landing',
  'login',
  'register',
  'forgot_password',
  'reset_password',
  'auth_callback',
]);

export function isPublicRoute(routeId: AppRouteId): boolean {
  return PUBLIC_ROUTE_IDS.has(routeId);
}

/** Resolves a pathname + optional query string deterministically to a FORMOS route match or explicit `unknown`. */
export function resolveRoute(rawPath: string): RouteMatch {
  const normalized = normalizePathname(rawPath);
  const search = extractSearchString(rawPath);
  const query = parseQueryParams(search);
  const entry = ROUTE_TABLE[normalized];
  if (entry) {
    return {
      ...entry,
      pathname: normalized,
      search,
      query,
    };
  }
  return {
    routeId: 'unknown',
    pathname: normalized,
    search,
    query,
    implementedInPhase4B: false,
    implemented: false,
    title: 'Route Not Found',
  };
}

export function getBrowserPathname(): string {
  if (typeof window === 'undefined' || !window.location) {
    return '/overview';
  }
  return normalizePathname(window.location.pathname);
}

export function getBrowserRouteUrl(): string {
  if (typeof window === 'undefined' || !window.location) {
    return '/overview';
  }
  return normalizeRouteUrl(`${window.location.pathname}${window.location.search ?? ''}`);
}

/**
 * Zero-dependency History-API router supporting direct URL entry, query parameters (e.g. ?sessionId=),
 * reload handling, browser Back/Forward (`popstate`), active navigation state, and unknown routes.
 */
export function useAppRouter(initialPath?: string) {
  const [locationUrl, setLocationUrl] = useState<string>(() =>
    normalizeRouteUrl(initialPath ?? getBrowserRouteUrl()),
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      setLocationUrl(
        normalizeRouteUrl(`${window.location.pathname}${window.location.search ?? ''}`),
      );
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((nextPath: string, options: { replace?: boolean } = {}) => {
    const normalizedUrl = normalizeRouteUrl(nextPath);
    if (typeof window !== 'undefined' && window.history) {
      const currentBrowserUrl = normalizeRouteUrl(
        `${window.location.pathname}${window.location.search ?? ''}`,
      );
      if (options.replace) {
        window.history.replaceState(null, '', normalizedUrl);
      } else if (currentBrowserUrl !== normalizedUrl) {
        window.history.pushState(null, '', normalizedUrl);
      }
    }
    setLocationUrl(normalizedUrl);
  }, []);

  const route = resolveRoute(locationUrl);

  return {
    route,
    pathname: route.pathname,
    navigate,
  };
}
