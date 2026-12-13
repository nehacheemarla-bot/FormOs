import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  ExternalLink,
  History,
  Mic,
  Search,
} from 'lucide-react';
import type { SessionCompletionClassification } from '../engines/workoutLifecycle';
import { tryGetExerciseDefinition } from '../exercises/exerciseRegistry';
import {
  defaultWorkoutStorage,
  resolveSessionExerciseId,
  type StoredWorkoutSession,
} from '../services/workoutStorage';
import {
  resolveScopedStorageKey,
  USER_DATA_DOMAIN,
} from '../services/userStorageScope';
import { useAppStore } from '../stores/appStore';
import { Badge, Button, Card, EmptyState, ErrorState, type BadgeTone } from '../components/ui';

export type HistoryStatusFilter = 'all' | SessionCompletionClassification;
export type HistoryDateFilter = 'all' | '7d' | '30d';

export function filterAndSortWorkoutSessions(
  sessions: readonly StoredWorkoutSession[],
  options: {
    statusFilter: HistoryStatusFilter;
    dateFilter: HistoryDateFilter;
    searchQuery: string;
    nowMs?: number;
  },
): StoredWorkoutSession[] {
  const nowMs = options.nowMs ?? Date.now();
  const cutoffMs =
    options.dateFilter === '7d'
      ? nowMs - 7 * 86_400_000
      : options.dateFilter === '30d'
        ? nowMs - 30 * 86_400_000
        : null;

  const q = options.searchQuery.trim().toLowerCase();

  return [...sessions]
    .sort((a, b) => {
      const ta = Date.parse(a.timestampIso);
      const tb = Date.parse(b.timestampIso);
      return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
    })
    .filter((session) => {
      if (options.statusFilter !== 'all' && session.status !== options.statusFilter) {
        return false;
      }
      if (cutoffMs !== null) {
        const ts = Date.parse(session.timestampIso);
        if (Number.isNaN(ts) || ts < cutoffMs) {
          return false;
        }
      }
      if (q) {
        const exId = resolveSessionExerciseId(session);
        const exLabel = tryGetExerciseDefinition(exId)?.displayName ?? exId;
        const haystack = [
          session.id,
          session.status,
          exLabel,
          exId,
          ...session.notes,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) {
          return false;
        }
      }
      return true;
    });
}

function getStatusBadge(status: SessionCompletionClassification): {
  label: string;
  tone: BadgeTone;
} {
  switch (status) {
    case 'completed':
      return { label: 'Completed', tone: 'success' };
    case 'incomplete':
      return { label: 'Incomplete', tone: 'warning' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'error' };
  }
}

export interface WorkoutHistoryViewProps {
  sessions: StoredWorkoutSession[];
  storageError: string | null;
  corruptedRecordsIgnored: number;
  onOpenReport: (sessionId: string) => void;
  onNavigate: (path: string) => void;
}

/**
 * Pure presentational Stitch-aligned Workout History view.
 * Sorts newest-first by timestamp, exposes honest classification & date filters,
 * handles storage errors/corrupted records cleanly, and links by session ID (never array index).
 */
export function WorkoutHistoryView({
  sessions,
  storageError,
  corruptedRecordsIgnored,
  onOpenReport,
  onNavigate,
}: WorkoutHistoryViewProps) {
  const [statusFilter, setStatusFilter] = useState<HistoryStatusFilter>('all');
  const [dateFilter, setDateFilter] = useState<HistoryDateFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    sessions[0]?.id ?? null,
  );

  const filteredSessions = useMemo(
    () =>
      filterAndSortWorkoutSessions(sessions, {
        statusFilter,
        dateFilter,
        searchQuery,
      }),
    [sessions, statusFilter, dateFilter, searchQuery],
  );

  const selectedSession =
    filteredSessions.find((s) => s.id === selectedSessionId) ??
    filteredSessions[0] ??
    null;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 border-b border-outline pb-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              Workout history · Newest first
            </span>
            <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-on-surface lg:text-4xl">
              Every session counts.
            </h1>
            <p className="mt-1 text-sm text-on-surface-variant">
              All persisted completed, incomplete, and cancelled workouts across supported exercises from local storage.
            </p>
          </div>

          <Button
            size="sm"
            variant="primary"
            onClick={() => onNavigate('/trainer')}
            icon={<Mic className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Ask AI Trainer
          </Button>
        </div>

        {/* Search + Status + Date Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search workout history"
                placeholder="Search notes or session ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-64 rounded-full border border-outline bg-surface-container-low py-1.5 pr-3 pl-8 text-xs text-on-surface placeholder:text-muted focus-visible:outline-2 focus-visible:outline-primary"
              />
            </div>

            {(['all', 'completed', 'incomplete', 'cancelled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                  statusFilter === st
                    ? 'border-primary bg-primary-container text-primary'
                    : 'border-outline bg-surface-container-low text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {st === 'all' ? 'All sessions' : st}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            {(['all', '7d', '30d'] as const).map((df) => (
              <button
                key={df}
                type="button"
                onClick={() => setDateFilter(df)}
                className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  dateFilter === df
                    ? 'border-primary bg-primary-container text-primary'
                    : 'border-outline bg-surface-container-low text-on-surface-variant'
                }`}
              >
                {df === 'all' ? 'All time' : df === '7d' ? 'Last 7d' : 'Last 30d'}
              </button>
            ))}
          </div>
        </div>

        {statusFilter !== 'all' && (
          <p className="text-xs text-warning">
            Active classification filter: showing <strong>{statusFilter}</strong> sessions only.
          </p>
        )}
      </header>

      {storageError && <ErrorState title="Workout storage unavailable" message={storageError} />}

      {corruptedRecordsIgnored > 0 && (
        <div className="flex items-center gap-2 rounded-[14px] border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-warning">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Ignored {corruptedRecordsIgnored} malformed record(s) while reading local workout
            history safely.
          </span>
        </div>
      )}

      {sessions.length === 0 ? (
        <EmptyState
          title="No stored workouts yet"
          description="Complete, pause-and-end, or cancel a workout in Live Session to inspect persistent session records here."
          action={
            <Button size="sm" variant="primary" onClick={() => onNavigate('/workouts')}>
              Go to Workout Planner
            </Button>
          }
        />
      ) : filteredSessions.length === 0 ? (
        <EmptyState
          title="No sessions match current filters"
          description="Clear your search query or switch back to All sessions / All time."
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setStatusFilter('all');
                setDateFilter('all');
                setSearchQuery('');
              }}
            >
              Reset filters
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Chronological Session Feed */}
          <ul className="flex flex-col gap-3 lg:col-span-7">
            {filteredSessions.map((session) => {
              const badge = getStatusBadge(session.status);
              const hasVerification = (session.coachingVerifications?.length ?? 0) > 0;
              const isSelected = selectedSession?.id === session.id;
              const exId = resolveSessionExerciseId(session);
              const exDef = tryGetExerciseDefinition(exId);
              const isHold =
                session.measurementType === 'timed_hold' || exDef?.measurementType === 'timed_hold';
              const holdSec = ((session.validHoldDurationMs ?? 0) / 1000).toFixed(1);

              return (
                <li key={session.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedSessionId(session.id)}
                    className={`w-full rounded-[16px] border p-4 text-left transition-colors ${
                      isSelected
                        ? 'border-primary bg-surface-container'
                        : 'border-outline bg-surface-container-low hover:bg-surface-container'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-headline text-base font-semibold text-on-surface">
                          {exDef?.displayName ?? exId}
                        </span>
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                        {hasVerification && (
                          <Badge tone="primary">
                            <Activity className="mr-1 h-3 w-3" aria-hidden="true" />
                            Verified cue
                          </Badge>
                        )}
                      </div>
                      <span className="font-metric text-sm font-semibold text-on-surface tabular-nums">
                        {isHold
                          ? `${holdSec}s${typeof session.holdTargetSeconds === 'number' ? ` / ${session.holdTargetSeconds}s` : ''} hold`
                          : `${session.validReps}${typeof session.targetReps === 'number' ? ` / ${session.targetReps}` : ''} reps`}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                      <span>{new Date(session.timestampIso).toLocaleString()}</span>
                      <span className="tabular-nums">
                        {session.durationSec}s
                        {typeof session.completedSets === 'number'
                          ? ` · ${session.completedSets} set(s)`
                          : ''}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Contextual Session Preview */}
          {selectedSession && (
            <Card tone="low" padding="md" className="flex flex-col gap-4 lg:col-span-5">
              <div className="flex items-start justify-between gap-3 border-b border-outline-variant pb-3">
                <div>
                  <span className="text-xs font-semibold text-primary">Selected session</span>
                  <h2 className="mt-0.5 font-headline text-lg font-semibold text-on-surface">
                    {tryGetExerciseDefinition(resolveSessionExerciseId(selectedSession))?.displayName ??
                      resolveSessionExerciseId(selectedSession)}
                  </h2>
                  <p className="text-xs text-muted">
                    {new Date(selectedSession.timestampIso).toLocaleString()}
                  </p>
                </div>
                <Badge tone={getStatusBadge(selectedSession.status).tone}>
                  {selectedSession.status}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                <div className="rounded-xl border border-outline bg-surface p-3">
                  <span className="block text-[11px] text-muted">Valid reps</span>
                  <span className="font-metric text-xl font-semibold text-primary">
                    {selectedSession.validReps}
                    {typeof selectedSession.targetReps === 'number'
                      ? ` / ${selectedSession.targetReps}`
                      : ''}
                  </span>
                </div>
                <div className="rounded-xl border border-outline bg-surface p-3">
                  <span className="block text-[11px] text-muted">Duration</span>
                  <span className="font-metric text-xl font-semibold text-on-surface">
                    {selectedSession.durationSec}s
                  </span>
                </div>
                <div className="rounded-xl border border-outline bg-surface p-3">
                  <span className="block text-[11px] text-muted">Avg tempo</span>
                  <span className="font-semibold text-on-surface">
                    {selectedSession.averageTempoNotation ?? 'Unavailable'}
                  </span>
                </div>
                <div className="rounded-xl border border-outline bg-surface p-3">
                  <span className="block text-[11px] text-muted">Avg depth</span>
                  <span className="font-semibold text-on-surface">
                    {selectedSession.averageDepth ?? 'Unavailable'}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-outline bg-surface p-3 text-xs">
                <span className="font-semibold text-on-surface">Session ID:</span>{' '}
                <code className="text-muted">{selectedSession.id}</code>
                <p className="mt-1 text-on-surface-variant">
                  Coaching cues: {selectedSession.coachingEvents?.length ?? 0} · Verifications:{' '}
                  {selectedSession.coachingVerifications?.length ?? 0} · Notes:{' '}
                  {selectedSession.notes.length}
                </p>
              </div>

              <Button
                variant="primary"
                onClick={() => onOpenReport(selectedSession.id)}
                icon={<ExternalLink className="h-4 w-4" aria-hidden="true" />}
              >
                Open full report
              </Button>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

/** Connected /history page reading real sessions safely and inspecting corrupted storage health. */
export function WorkoutHistoryPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const lastSavedSessionId = useAppStore((s) => s.lastSavedSessionId);

  const { sessions, storageError, corruptedRecordsIgnored } = useMemo(() => {
    void lastSavedSessionId;
    if (typeof window === 'undefined' || !window.localStorage) {
      return {
        sessions: [],
        storageError: null,
        corruptedRecordsIgnored: 0,
      };
    }

    let rawCount = 0;
    let err: string | null = null;
    try {
      const raw = window.localStorage.getItem(
        resolveScopedStorageKey(USER_DATA_DOMAIN.workoutSessions),
      );
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          rawCount = parsed.length;
        } else {
          err = 'Workout storage payload was not an array; showing safe empty history.';
        }
      }
    } catch {
      err = 'Stored workout JSON appears corrupted; unable to parse raw history.';
    }

    const valid = defaultWorkoutStorage.loadSessions();
    return {
      sessions: valid,
      storageError: err,
      corruptedRecordsIgnored: rawCount > valid.length ? rawCount - valid.length : 0,
    };
  }, [lastSavedSessionId]);

  return (
    <WorkoutHistoryView
      sessions={sessions}
      storageError={storageError}
      corruptedRecordsIgnored={corruptedRecordsIgnored}
      onOpenReport={(id) => onNavigate(`/report?sessionId=${encodeURIComponent(id)}`)}
      onNavigate={onNavigate}
    />
  );
}
