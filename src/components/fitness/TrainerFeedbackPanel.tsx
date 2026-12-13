import { useMemo, useState } from 'react';
import { MessageSquare, Volume2, VolumeX } from 'lucide-react';
import type { CoachingDecisionEvent } from '../../engines/coachingTypes';
import { EXERCISE_CATALOGUE, tryGetExerciseDefinition } from '../../exercises/exerciseRegistry';
import {
  isBrowserSpeechSupported,
  speakBrowserUtterance,
} from '../../features/voice/browserSpeechService';
import { Badge, Button, Card, EmptyState, type BadgeTone } from '../ui';

export interface TrainerFeedbackPanelProps {
  latestEvent: CoachingDecisionEvent | null;
  history: readonly CoachingDecisionEvent[];
  spokenCoachingEnabled: boolean;
  currentExerciseId: string;
  onReplayMessage?: (event: CoachingDecisionEvent) => void;
}

function severityTone(sev: CoachingDecisionEvent['severity']): BadgeTone {
  switch (sev) {
    case 'critical':
      return 'error';
    case 'warning':
      return 'warning';
    default:
      return 'primary';
  }
}

function resolveSpokenBadge(
  event: CoachingDecisionEvent,
  spokenEnabled: boolean,
): { label: string; tone: BadgeTone } {
  const st = event.spokenDeliveryState;
  if (st === 'completed') return { label: 'Spoken: completed', tone: 'success' };
  if (st === 'playing') return { label: 'Spoken: playing', tone: 'primary' };
  if (st === 'queued') return { label: 'Spoken: queued', tone: 'neutral' };
  if (st === 'interrupted') return { label: 'Spoken: interrupted', tone: 'warning' };
  if (st === 'failed') return { label: 'Spoken: failed', tone: 'error' };
  if (st === 'disabled' || !spokenEnabled) return { label: 'Spoken: disabled', tone: 'neutral' };
  if (event.spokenDeliveryStatus === 'delivered') return { label: 'Spoken: completed', tone: 'success' };
  return { label: 'Visual only', tone: 'neutral' };
}

/**
 * Prominent real-time trainer coaching panel showing latest prioritized cue, measured value,
 * spoken delivery status, and interactive category/exercise-filterable timeline with zero-duplicate Replay.
 */
export function TrainerFeedbackPanel({
  latestEvent,
  history,
  spokenCoachingEnabled,
  currentExerciseId,
  onReplayMessage,
}: TrainerFeedbackPanelProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [exerciseFilter, setExerciseFilter] = useState<string>('all');
  const [replayingId, setReplayingId] = useState<string | null>(null);

  const filteredHistory = useMemo(() => {
    return history.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      const ex = item.exerciseId ?? 'bodyweight_squat';
      if (exerciseFilter !== 'all' && ex !== exerciseFilter) {
        return false;
      }
      return true;
    });
  }, [categoryFilter, exerciseFilter, history]);

  function handleReplay(event: CoachingDecisionEvent) {
    if (onReplayMessage) {
      onReplayMessage(event);
      return;
    }
    setReplayingId(event.id);
    speakBrowserUtterance(event.message, {
      onEnd: () => setReplayingId(null),
      onError: () => setReplayingId(null),
    });
  }

  const speechAvailable = isBrowserSpeechSupported();
  const activeDef = tryGetExerciseDefinition(latestEvent?.exerciseId ?? currentExerciseId);

  return (
    <Card tone="low" padding="md" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-primary" />
          <h3 className="font-headline text-sm font-semibold text-on-surface">
            Trainer Feedback &amp; Coaching Timeline
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={spokenCoachingEnabled ? 'success' : 'neutral'}>
            {spokenCoachingEnabled ? 'Voice alerts on' : 'Voice muted'}
          </Badge>
          <span className="font-mono text-[11px] text-muted">{history.length} cue(s)</span>
        </div>
      </div>

      {/* Prominent latest coaching cue */}
      {latestEvent ? (
        <div className="rounded-2xl border border-primary/30 bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={severityTone(latestEvent.severity)}>{latestEvent.severity}</Badge>
              <Badge tone="neutral">{latestEvent.category.replace(/_/g, ' ')}</Badge>
              {activeDef && <Badge tone="neutral">{activeDef.displayName}</Badge>}
            </div>
            <Badge tone={resolveSpokenBadge(latestEvent, spokenCoachingEnabled).tone}>
              {resolveSpokenBadge(latestEvent, spokenCoachingEnabled).label}
            </Badge>
          </div>
          <p className="mt-2.5 text-base font-medium text-on-surface">
            &ldquo;{latestEvent.message}&rdquo;
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-muted">
            {latestEvent.measuredValue !== null && (
              <span>
                Measured:{' '}
                <strong className="font-mono text-on-surface-variant">
                  {String(latestEvent.measuredValue)}
                </strong>
              </span>
            )}
            {latestEvent.repNumber !== null && (
              <span>Rep #{latestEvent.repNumber}</span>
            )}
            {typeof latestEvent.holdDurationMs === 'number' && latestEvent.holdDurationMs > 0 && (
              <span>Hold {(latestEvent.holdDurationMs / 1000).toFixed(1)}s</span>
            )}
            {latestEvent.deliveryProvider && (
              <span>Provider: {latestEvent.deliveryProvider.replace(/_/g, ' ')}</span>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-outline bg-surface p-3.5 text-xs text-on-surface-variant">
          Deterministic movement, tracking, and rhythm coaching cues appear here automatically during an active session.
        </div>
      )}

      {/* Timeline filters */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant pt-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter feedback by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-outline bg-surface px-2.5 py-1 text-xs text-on-surface"
          >
            <option value="all">All categories</option>
            <option value="tracking">Tracking</option>
            <option value="form_correction">Form correction</option>
            <option value="tempo">Tempo</option>
            <option value="reinforcement">Reinforcement</option>
            <option value="milestone">Milestone</option>
            <option value="recovery">Recovery</option>
          </select>

          <select
            aria-label="Filter feedback by exercise"
            value={exerciseFilter}
            onChange={(e) => setExerciseFilter(e.target.value)}
            className="rounded-lg border border-outline bg-surface px-2.5 py-1 text-xs text-on-surface"
          >
            <option value="all">All exercises</option>
            {EXERCISE_CATALOGUE.map((ex) => (
              <option key={ex.exerciseId} value={ex.exerciseId}>
                {ex.displayName}
              </option>
            ))}
          </select>
        </div>
        <span className="text-[11px] text-muted">
          Showing {filteredHistory.length} of {history.length}
        </span>
      </div>

      {/* Event list */}
      {filteredHistory.length === 0 ? (
        <EmptyState
          title="No matching coaching events"
          description="Matching coaching feedback messages appear chronologically as the workout progresses."
        />
      ) : (
        <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
          {filteredHistory.slice(0, 20).map((item) => {
            const spokenBadge = resolveSpokenBadge(item, spokenCoachingEnabled);
            const itemEx = tryGetExerciseDefinition(item.exerciseId ?? 'bodyweight_squat');
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-outline bg-surface px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={severityTone(item.severity)}>{item.category}</Badge>
                    {itemEx && <span className="font-mono text-[10px] text-muted">{itemEx.displayName}</span>}
                    <span className="font-mono text-[10px] text-muted">
                      {typeof item.relativeSessionMs === 'number'
                        ? `+${(item.relativeSessionMs / 1000).toFixed(1)}s`
                        : new Date(item.timestampMs).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="mt-1 text-on-surface">{item.message}</p>
                  <p className="mt-0.5 text-[10px] text-muted">{spokenBadge.label}</p>
                </div>

                {speechAvailable ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleReplay(item)}
                    icon={<Volume2 className="h-3.5 w-3.5" />}
                  >
                    {replayingId === item.id ? 'Speaking' : 'Replay'}
                  </Button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[10px] text-muted">
                    <VolumeX className="h-3 w-3" /> No TTS
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
