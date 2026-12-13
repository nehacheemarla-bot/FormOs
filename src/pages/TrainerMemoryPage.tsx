import { useMemo, useState } from 'react';
import {
  BookmarkCheck,
  Brain,
  Check,
  Edit3,
  Eye,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import {
  formatPreferenceValue,
  getConfirmedPreferences,
  getPendingSuggestions,
  MEMORY_CATEGORY_LABELS,
  retrieveRelevantTrainerContext,
} from '../engines/trainerMemoryEngine';
import {
  MAX_WORKOUT_DURATION_MIN,
  MIN_WORKOUT_DURATION_MIN,
  TRAINER_MEMORY_CATEGORIES,
  type MemoryRetrievalIntent,
  type RelevantTrainerMemoryContext,
  type TrainerMemoryCategory,
  type TrainerMemoryRecord,
  type TrainerMemoryValue,
} from '../engines/trainerMemoryTypes';
import { MAX_REST_SECONDS, MIN_REST_SECONDS } from '../engines/workoutLifecycle';
import {
  runManualClearPreferences,
  runManualDeletePreference,
  runManualResolvePendingPreference,
  runManualSavePreference,
} from '../features/agent/workoutLifecycleActions';
import type { VoiceConnectionState } from '../features/voice/voiceTypes';
import { useAppStore, type AgentActivityState } from '../stores/appStore';
import type { WorkoutStatus } from '../types/contracts';
import {
  Badge,
  Button,
  Card,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  Input,
  Select,
} from '../components/ui';
import { TrainerOrb } from '../components/voice/TrainerOrb';

const CATEGORY_OPTIONS: Record<TrainerMemoryCategory, readonly string[]> = {
  fitness_goal: ['general_fitness', 'strength', 'endurance', 'consistency'],
  experience_level: ['beginner', 'intermediate', 'advanced', 'unspecified'],
  equipment: ['bodyweight', 'dumbbells', 'resistance_bands'],
  preferred_workout_duration_min: [],
  preferred_rest_duration_sec: [],
  coaching_style: ['concise', 'detailed', 'encouraging', 'neutral'],
  coaching_frequency: ['essential', 'standard', 'frequent'],
};

const DEFAULT_CATEGORY_VALUE: Record<TrainerMemoryCategory, string> = {
  fitness_goal: 'general_fitness',
  experience_level: 'beginner',
  equipment: 'bodyweight',
  preferred_workout_duration_min: '20',
  preferred_rest_duration_sec: '60',
  coaching_style: 'encouraging',
  coaching_frequency: 'standard',
};

export interface TrainerMemoryPageViewProps {
  records: TrainerMemoryRecord[];
  relevantContext: RelevantTrainerMemoryContext;
  contextIntent: MemoryRetrievalIntent;
  voiceStatus: VoiceConnectionState;
  agentActivity: AgentActivityState;
  workoutStatus: WorkoutStatus;
  error: string | null;
  onChangeIntent: (intent: MemoryRetrievalIntent) => void;
  onSavePreference: (category: TrainerMemoryCategory, value: unknown) => void;
  onDeletePreference: (category: TrainerMemoryCategory) => void;
  onClearMemory: () => void;
  onResolvePending: (id: string, decision: 'confirmed' | 'dismissed') => void;
  onNavigate: (path: string) => void;
}

/**
 * Pure presentational Stitch-aligned Trainer Memory screen (`formos_trainer_memory`).
 * Supports all 7 schema-validated preference categories, edit/delete, pending suggestion isolation,
 * two-step confirmed clear-memory, local-only privacy disclosures, and live Gemini context preview.
 */
export function TrainerMemoryPageView({
  records,
  relevantContext,
  contextIntent,
  voiceStatus,
  agentActivity,
  workoutStatus,
  error,
  onChangeIntent,
  onSavePreference,
  onDeletePreference,
  onClearMemory,
  onResolvePending,
  onNavigate,
}: TrainerMemoryPageViewProps) {
  const confirmed = getConfirmedPreferences(records);
  const pending = getPendingSuggestions(records);

  const [selectedCategory, setSelectedCategory] =
    useState<TrainerMemoryCategory>('preferred_rest_duration_sec');
  const [draftValue, setDraftValue] = useState<string>(
    DEFAULT_CATEGORY_VALUE.preferred_rest_duration_sec,
  );
  const [editingCategory, setEditingCategory] = useState<TrainerMemoryCategory | null>(null);
  const [editDraft, setEditDraft] = useState<string>('');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  function parseDraft(category: TrainerMemoryCategory, raw: string): unknown {
    if (
      category === 'preferred_rest_duration_sec' ||
      category === 'preferred_workout_duration_min'
    ) {
      return Number(raw);
    }
    return raw;
  }

  function handleCategoryChange(nextCategory: TrainerMemoryCategory) {
    setSelectedCategory(nextCategory);
    setDraftValue(DEFAULT_CATEGORY_VALUE[nextCategory]);
  }

  const optionsForSelected = CATEGORY_OPTIONS[selectedCategory];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 border-b border-outline pb-5 lg:flex-row lg:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Brain className="h-3.5 w-3.5" aria-hidden="true" />
            Persistent memory · 7 validated categories
          </span>
          <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-on-surface lg:text-4xl">
            Your trainer knows you.
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-on-surface-variant">
            FORMOS stores only explicitly confirmed preferences locally in your browser. Clearing
            preferences never erases your workout history or personal records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="primary">{confirmed.length} confirmed</Badge>
          {confirmed.length > 0 && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => setConfirmClearOpen(true)}
            >
              Clear memories
            </Button>
          )}
        </div>
      </header>

      {error && <ErrorState title="Memory validation error" message={error} />}

      {/* Top Grid: 7-Category Overview + Add Form & Voice Card */}
      <section className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <Card tone="low" padding="md" className="flex flex-col justify-between gap-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-base font-semibold text-on-surface">
              Supported preference categories
            </h2>
            <span className="text-xs text-muted">Single confirmed value per category</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
            {TRAINER_MEMORY_CATEGORIES.map((category) => {
              const current = confirmed.find((item) => item.category === category);
              return (
                <div
                  key={category}
                  className={`rounded-[12px] border p-3 ${
                    current ? 'border-primary/40 bg-surface' : 'border-outline bg-surface'
                  }`}
                >
                  <span className="block text-[11px] font-semibold text-muted">
                    {MEMORY_CATEGORY_LABELS[category]}
                  </span>
                  <span
                    className={`mt-1 block text-sm font-semibold ${
                      current ? 'text-on-surface' : 'text-on-surface-variant'
                    }`}
                  >
                    {current ? formatPreferenceValue(category, current.value) : 'Not set'}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Add / Update Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSavePreference(selectedCategory, parseDraft(selectedCategory, draftValue));
            }}
            className="grid grid-cols-1 items-end gap-3 border-t border-outline-variant pt-4 sm:grid-cols-3"
          >
            <Select
              id="memory-category-select"
              label="Preference category"
              value={selectedCategory}
              onChange={(e) =>
                handleCategoryChange(e.target.value as TrainerMemoryCategory)
              }
            >
              {TRAINER_MEMORY_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {MEMORY_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </Select>

            {optionsForSelected.length > 0 ? (
              <Select
                id="memory-value-select"
                label="Value"
                value={draftValue}
                onChange={(e) => setDraftValue(e.target.value)}
              >
                {optionsForSelected.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt.replace(/_/g, ' ')}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                id="memory-value-input"
                type="number"
                min={
                  selectedCategory === 'preferred_rest_duration_sec'
                    ? MIN_REST_SECONDS
                    : MIN_WORKOUT_DURATION_MIN
                }
                max={
                  selectedCategory === 'preferred_rest_duration_sec'
                    ? MAX_REST_SECONDS
                    : MAX_WORKOUT_DURATION_MIN
                }
                label={
                  selectedCategory === 'preferred_rest_duration_sec'
                    ? `Seconds (${MIN_REST_SECONDS}–${MAX_REST_SECONDS})`
                    : `Minutes (${MIN_WORKOUT_DURATION_MIN}–${MAX_WORKOUT_DURATION_MIN})`
                }
                value={draftValue}
                onChange={(e) => setDraftValue(e.target.value)}
              />
            )}

            <Button
              type="submit"
              variant="primary"
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
            >
              Save preference
            </Button>
          </form>
        </Card>

        {/* Right 5 cols: Voice Memory Interaction & Gemini Context Preview */}
        <Card tone="low" padding="md" className="flex flex-col justify-between gap-4 lg:col-span-5">
          <div className="flex items-center gap-3">
            <TrainerOrb
              voiceStatus={voiceStatus}
              agentActivity={agentActivity}
              workoutStatus={workoutStatus}
              size="sm"
            />
            <div>
              <p className="text-xs font-semibold text-primary">Update memory by voice</p>
              <p className="text-[11px] text-muted">ConfirmationGate protected</p>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-on-surface-variant">
            Tell Gemini Live what to save or forget. FORMOS asks for confirmation first and persists
            only after confirmed execution.
          </p>

          <div className="flex flex-wrap gap-2 text-xs text-on-surface-variant">
            <span className="rounded-full border border-outline bg-surface px-3 py-1">
              &ldquo;Remember 60s rest&rdquo;
            </span>
            <span className="rounded-full border border-outline bg-surface px-3 py-1">
              &ldquo;Keep cues concise&rdquo;
            </span>
            <span className="rounded-full border border-outline bg-surface px-3 py-1">
              &ldquo;Forget rest preference&rdquo;
            </span>
          </div>

          <div className="flex flex-col gap-2 border-t border-outline-variant pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface">
                <Eye className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Gemini context preview
              </span>
              <select
                aria-label="Context retrieval intent"
                value={contextIntent}
                onChange={(e) => onChangeIntent(e.target.value as MemoryRetrievalIntent)}
                className="rounded-lg border border-outline bg-surface px-2 py-1 text-xs text-on-surface"
              >
                <option value="workout_prep">Workout prep</option>
                <option value="coaching">Coaching</option>
                <option value="performance">Performance</option>
                <option value="general">General</option>
              </select>
            </div>

            {(() => {
              const contextEntries = Object.entries(
                relevantContext.relevantConfirmed,
              ) as Array<[TrainerMemoryCategory, TrainerMemoryValue]>;
              if (contextEntries.length === 0) {
                return (
                  <p className="text-xs text-muted">
                    No confirmed preferences selected for &ldquo;{contextIntent}&rdquo; intent.
                  </p>
                );
              }
              return (
                <ul className="space-y-1 text-xs text-on-surface-variant">
                  {contextEntries.map(([category, value]) => (
                    <li key={category}>
                      <strong className="text-on-surface">
                        {MEMORY_CATEGORY_LABELS[category]}:
                      </strong>{' '}
                      {formatPreferenceValue(category, value)}
                    </li>
                  ))}
                </ul>
              );
            })()}
          </div>
        </Card>
      </section>

      {/* Confirmed Preferences + Pending Suggestions */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card tone="low" padding="md" className="flex flex-col gap-4 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 font-headline text-base font-semibold text-on-surface">
              <BookmarkCheck className="h-4 w-4 text-primary" aria-hidden="true" />
              Confirmed preferences
            </h2>
            <span className="text-xs text-muted tabular-nums">{confirmed.length} active</span>
          </div>

          {confirmed.length === 0 ? (
            <EmptyState
              title="No confirmed preferences yet"
              description="Use the form above or speak with Gemini Live to store training preferences."
            />
          ) : (
            <ul className="flex flex-col gap-2.5">
              {confirmed.map((rec) => {
                const isEditing = editingCategory === rec.category;
                const editOpts = CATEGORY_OPTIONS[rec.category];
                return (
                  <li
                    key={rec.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-outline bg-surface px-4 py-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-on-surface">
                          {MEMORY_CATEGORY_LABELS[rec.category]}
                        </span>
                        <Badge tone="success">Confirmed</Badge>
                        <span className="text-[11px] text-muted">{rec.source}</span>
                      </div>

                      {isEditing ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {editOpts.length > 0 ? (
                            <select
                              aria-label={`Edit ${rec.category}`}
                              value={editDraft}
                              onChange={(e) => setEditDraft(e.target.value)}
                              className="rounded-lg border border-outline bg-surface-container-low px-2.5 py-1 text-xs text-on-surface"
                            >
                              {editOpts.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt.replace(/_/g, ' ')}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="number"
                              aria-label={`Edit ${rec.category}`}
                              value={editDraft}
                              onChange={(e) => setEditDraft(e.target.value)}
                              className="w-24 rounded-lg border border-outline bg-surface-container-low px-2.5 py-1 text-xs text-on-surface"
                            />
                          )}
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => {
                              onSavePreference(rec.category, parseDraft(rec.category, editDraft));
                              setEditingCategory(null);
                            }}
                          >
                            Save
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditingCategory(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <p className="mt-1 text-sm font-semibold text-primary">
                          {formatPreferenceValue(rec.category, rec.value)}
                        </p>
                      )}

                      <p className="mt-0.5 text-[11px] text-muted">
                        Updated {new Date(rec.updatedAtIso).toLocaleString()}
                      </p>
                    </div>

                    {!isEditing && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Edit ${MEMORY_CATEGORY_LABELS[rec.category]}`}
                          onClick={() => {
                            setEditingCategory(rec.category);
                            setEditDraft(String(rec.value));
                          }}
                          icon={<Edit3 className="h-3.5 w-3.5" aria-hidden="true" />}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Delete ${MEMORY_CATEGORY_LABELS[rec.category]}`}
                          onClick={() => onDeletePreference(rec.category)}
                          icon={<Trash2 className="h-3.5 w-3.5 text-error" aria-hidden="true" />}
                        >
                          Delete
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card tone="low" padding="md" className="flex flex-col gap-4 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 font-headline text-base font-semibold text-on-surface">
              <ShieldCheck className="h-4 w-4 text-warning" aria-hidden="true" />
              Pending suggestions
            </h2>
            <Badge tone="warning">Isolated until confirmed</Badge>
          </div>

          {pending.length === 0 ? (
            <EmptyState
              title="No pending suggestions"
              description="Proposed suggestions remain separated from confirmed preferences until you explicitly confirm them."
            />
          ) : (
            <ul className="flex flex-col gap-2.5">
              {pending.map((item) => (
                <li
                  key={item.id}
                  className="rounded-[12px] border border-warning/30 bg-surface p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-on-surface">
                      {MEMORY_CATEGORY_LABELS[item.category]} →{' '}
                      {formatPreferenceValue(item.category, item.value)}
                    </span>
                    <Badge tone="warning">Pending</Badge>
                  </div>
                  <div className="mt-2.5 flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => onResolvePending(item.id, 'confirmed')}
                      icon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      Confirm
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => onResolvePending(item.id, 'dismissed')}
                      icon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      Dismiss
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      {/* Local-Only Privacy Footer */}
      <Card tone="low" padding="md" className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          <p className="max-w-3xl text-xs leading-relaxed text-on-surface-variant">
            Saved locally under <code>formos.trainer_memory.v1</code> for this browser profile only
            — no cloud synchronization or raw media storage. Deleting a preference immediately
            excludes it from subsequent Gemini Live context updates.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => onNavigate('/live')}>
          Apply in Live Session →
        </Button>
      </Card>

      <ConfirmationDialog
        open={confirmClearOpen}
        title="Clear all saved trainer preferences?"
        message="This deletes your confirmed and pending trainer preferences from localStorage. Your workout sessions, personal records, and recommendation history will remain intact."
        confirmLabel="Clear memories"
        cancelLabel="Keep memories"
        destructive
        onConfirm={() => {
          setConfirmClearOpen(false);
          onClearMemory();
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}

/** Connected /memory page executing validated memory mutations shared with Gemini voice tools. */
export function TrainerMemoryPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { voice } = useAppRuntime();
  const records = useAppStore((s) => s.trainerMemoryRecords);
  const workoutStatus = useAppStore((s) => s.workout.status);
  const [contextIntent, setContextIntent] = useState<MemoryRetrievalIntent>('workout_prep');
  const [error, setError] = useState<string | null>(null);

  const relevantContext = useMemo(
    () => retrieveRelevantTrainerContext(records, contextIntent),
    [records, contextIntent],
  );

  function handleSave(category: TrainerMemoryCategory, value: unknown) {
    const res = runManualSavePreference(category, value);
    setError(res.ok ? null : res.error);
  }

  function handleDelete(category: TrainerMemoryCategory) {
    const res = runManualDeletePreference(category);
    setError(res.ok ? null : res.error);
  }

  function handleClear() {
    const res = runManualClearPreferences();
    setError(res.ok ? null : res.error);
  }

  function handleResolvePending(id: string, decision: 'confirmed' | 'dismissed') {
    const res = runManualResolvePendingPreference(id, decision);
    setError(res.ok ? null : res.error);
  }

  return (
    <TrainerMemoryPageView
      records={records}
      relevantContext={relevantContext}
      contextIntent={contextIntent}
      voiceStatus={voice.voiceStatus}
      agentActivity={voice.agentActivity}
      workoutStatus={workoutStatus}
      error={error}
      onChangeIntent={setContextIntent}
      onSavePreference={handleSave}
      onDeletePreference={handleDelete}
      onClearMemory={handleClear}
      onResolvePending={handleResolvePending}
      onNavigate={onNavigate}
    />
  );
}
