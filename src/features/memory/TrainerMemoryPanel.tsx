import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  Check,
  Edit3,
  Eye,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatPreferenceValue,
  getConfirmedPreferences,
  getPendingSuggestions,
  MEMORY_CATEGORY_LABELS,
  retrieveRelevantTrainerContext,
} from '../../engines/trainerMemoryEngine';
import {
  TRAINER_MEMORY_CATEGORIES,
  type MemoryRetrievalIntent,
  type RelevantTrainerMemoryContext,
  type TrainerMemoryCategory,
  type TrainerMemoryRecord,
} from '../../engines/trainerMemoryTypes';
import {
  runManualClearPreferences,
  runManualDeletePreference,
  runManualResolvePendingPreference,
  runManualSavePreference,
} from '../agent/workoutLifecycleActions';
import { useAppStore } from '../../stores/appStore';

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

export interface TrainerMemoryViewProps {
  records: TrainerMemoryRecord[];
  relevantContext: RelevantTrainerMemoryContext;
  error: string | null;
  onSavePreference: (category: TrainerMemoryCategory, value: unknown) => void;
  onDeletePreference: (category: TrainerMemoryCategory) => void;
  onClearMemory: () => void;
  onResolvePending: (id: string, decision: 'confirmed' | 'dismissed') => void;
}

/**
 * Pure presentational laboratory view for Phase 3F Persistent Personalized Trainer Memory.
 */
export function TrainerMemoryView({
  records,
  relevantContext,
  error,
  onSavePreference,
  onDeletePreference,
  onClearMemory,
  onResolvePending,
}: TrainerMemoryViewProps) {
  const confirmed = getConfirmedPreferences(records);
  const pending = getPendingSuggestions(records);

  const [selectedCategory, setSelectedCategory] =
    useState<TrainerMemoryCategory>('preferred_rest_duration_sec');
  const [draftValue, setDraftValue] = useState<string>(
    DEFAULT_CATEGORY_VALUE.preferred_rest_duration_sec,
  );
  const [editingCategory, setEditingCategory] = useState<TrainerMemoryCategory | null>(null);
  const [editValue, setEditValue] = useState<string>('');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const selectOptions = CATEGORY_OPTIONS[selectedCategory];

  function handleCategoryChange(nextCategory: TrainerMemoryCategory) {
    setSelectedCategory(nextCategory);
    const existing = confirmed.find((r) => r.category === nextCategory);
    if (existing) {
      setDraftValue(
        Array.isArray(existing.value) ? existing.value.join(', ') : String(existing.value),
      );
    } else {
      setDraftValue(DEFAULT_CATEGORY_VALUE[nextCategory]);
    }
  }

  function handleAddSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSavePreference(selectedCategory, draftValue);
  }

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/70 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <BookmarkCheck className="h-4 w-4 text-sky-400" />
            Trainer Memory & Personalization (Phase 3F)
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Confirmed local preferences applied to rest timing, coaching frequency/style, and
            workout context.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded border border-slate-700 bg-slate-800/80 px-2.5 py-1 font-mono text-xs text-slate-300">
            confirmed: {confirmed.length} • pending: {pending.length}
          </span>

          {confirmed.length > 0 && !confirmClearOpen && (
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-600/20 px-2.5 py-1 text-xs font-medium text-rose-200 hover:bg-rose-600/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Memory
            </button>
          )}
        </div>
      </div>

      {confirmClearOpen && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
          <span>
            Confirm clearing all saved trainer preferences? Workout history, PRs, and
            recommendations remain intact.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClearMemory();
                setConfirmClearOpen(false);
              }}
              className="rounded border border-rose-500/40 bg-rose-600/20 px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-600/30"
            >
              Confirm Clear All
            </button>
            <button
              type="button"
              onClick={() => setConfirmClearOpen(false)}
              className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Add / Update Preference Form */}
      <form
        onSubmit={handleAddSubmit}
        className="mt-4 flex flex-wrap items-end gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
      >
        <div className="min-w-[200px] flex-1">
          <label className="block text-[11px] text-slate-400">Preference Category</label>
          <select
            value={selectedCategory}
            onChange={(e) => handleCategoryChange(e.target.value as TrainerMemoryCategory)}
            className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
          >
            {TRAINER_MEMORY_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {MEMORY_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-[180px] flex-1">
          <label className="block text-[11px] text-slate-400">
            {selectedCategory === 'equipment'
              ? 'Equipment (comma-separated: bodyweight, dumbbells, resistance_bands)'
              : selectedCategory === 'preferred_rest_duration_sec'
                ? 'Seconds (5–600)'
                : selectedCategory === 'preferred_workout_duration_min'
                  ? 'Minutes (5–180)'
                  : 'Value'}
          </label>
          {selectOptions.length > 0 && selectedCategory !== 'equipment' ? (
            <select
              value={draftValue}
              onChange={(e) => setDraftValue(e.target.value)}
              className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
            >
              {selectOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          ) : (
            <input
              type={
                selectedCategory === 'preferred_rest_duration_sec' ||
                selectedCategory === 'preferred_workout_duration_min'
                  ? 'number'
                  : 'text'
              }
              value={draftValue}
              onChange={(e) => setDraftValue(e.target.value)}
              className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
            />
          )}
        </div>

        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-600/20 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-600/30"
        >
          <Plus className="h-3.5 w-3.5" />
          Save Preference
        </button>
      </form>

      {/* Confirmed Preferences + Relevant Context */}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 lg:col-span-2">
          <h3 className="text-xs font-semibold tracking-wider text-slate-300 uppercase">
            Confirmed Preferences
          </h3>

          {confirmed.length === 0 ? (
            <div className="mt-3 rounded border border-slate-800/80 bg-slate-900/40 p-4 text-xs text-slate-400">
              <p className="font-medium text-slate-300">No preferences saved yet.</p>
              <p className="mt-1">
                Tell FORMOS how you prefer to train (for example: &ldquo;Remember that I prefer 60
                seconds of rest&rdquo;) or add a preference above.
              </p>
            </div>
          ) : (
            <ul className="mt-3 space-y-2 text-xs">
              {confirmed.map((rec) => {
                const isEditing = editingCategory === rec.category;
                return (
                  <li
                    key={rec.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900/60 p-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-200">
                          {MEMORY_CATEGORY_LABELS[rec.category]}
                        </span>
                        <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                          {rec.confirmationStatus}
                        </span>
                        <span className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                          {rec.source}
                        </span>
                      </div>

                      {isEditing ? (
                        <div className="mt-2 flex items-center gap-2">
                          <input
                            type="text"
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              onSavePreference(rec.category, editValue);
                              setEditingCategory(null);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-600/20 px-2 py-1 text-[11px] text-emerald-200"
                          >
                            <Check className="h-3 w-3" />
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCategory(null)}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300"
                          >
                            <X className="h-3 w-3" />
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <p className="mt-1 font-mono text-sm text-sky-300">
                          {formatPreferenceValue(rec.category, rec.value)}
                        </p>
                      )}

                      <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                        Updated: {new Date(rec.updatedAtIso).toLocaleString()}
                      </p>
                    </div>

                    {!isEditing && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCategory(rec.category);
                            setEditValue(
                              Array.isArray(rec.value) ? rec.value.join(', ') : String(rec.value),
                            );
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
                        >
                          <Edit3 className="h-3 w-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeletePreference(rec.category)}
                          className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-600/20 px-2 py-1 text-[11px] text-rose-200 hover:bg-rose-600/30"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {pending.length > 0 && (
            <div className="mt-4 border-t border-slate-800 pt-3">
              <h4 className="text-xs font-semibold tracking-wider text-amber-300 uppercase">
                Pending Suggestions (Awaiting Explicit Confirmation)
              </h4>
              <ul className="mt-2 space-y-2 text-xs">
                {pending.map((sug) => (
                  <li
                    key={sug.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/30 bg-amber-950/20 p-2.5"
                  >
                    <div>
                      <p className="font-mono text-amber-200">
                        {MEMORY_CATEGORY_LABELS[sug.category]}:{' '}
                        {formatPreferenceValue(sug.category, sug.value)}
                      </p>
                      {sug.reason && <p className="mt-0.5 text-[11px] text-slate-300">{sug.reason}</p>}
                      {sug.evidence && (
                        <p className="font-mono text-[10px] text-slate-400">
                          Evidence: {sug.evidence}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onResolvePending(sug.id, 'confirmed')}
                        className="rounded border border-emerald-500/40 bg-emerald-600/20 px-2 py-1 text-[11px] text-emerald-200"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => onResolvePending(sug.id, 'dismissed')}
                        className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300"
                      >
                        Dismiss
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Relevant Context Preview & Privacy Controls */}
        <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-xs">
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
              <Eye className="h-3.5 w-3.5 text-sky-400" />
              Relevant Gemini Context Preview
            </h3>
            <dl className="mt-3 space-y-2">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Active intent</dt>
                <dd className="font-mono text-slate-200">{relevantContext.intent}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Scope</dt>
                <dd className="font-mono text-slate-200">current browser only</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Default rest</dt>
                <dd className="font-mono text-slate-200">
                  {relevantContext.preferredRestSec !== null
                    ? `${relevantContext.preferredRestSec}s (pref)`
                    : '60s (default)'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Coaching style</dt>
                <dd className="font-mono text-slate-200">
                  {relevantContext.coachingStyle ?? 'default'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Coaching freq</dt>
                <dd className="font-mono text-slate-200">
                  {relevantContext.coachingFrequency ?? 'standard'}
                </dd>
              </div>
            </dl>
            <pre className="mt-3 max-h-28 overflow-auto rounded border border-slate-800 bg-slate-900/70 p-2 font-mono text-[10px] text-slate-300">
              {JSON.stringify(relevantContext.relevantConfirmed, null, 2)}
            </pre>
          </div>

          <p className="flex items-start gap-1.5 border-t border-slate-800 pt-3 text-[11px] text-slate-500">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
            <span>
              Stored locally in browser <code>localStorage</code> only (not cloud-synced). No raw
              video, audio, or full transcripts are stored. Deleting removes preferences from all
              future context updates.
            </span>
          </p>
        </div>
      </div>
    </section>
  );
}

export function TrainerMemoryPanel() {
  const records = useAppStore((s) => s.trainerMemoryRecords);
  const workoutStatus = useAppStore((s) => s.workout.status);
  const [error, setError] = useState<string | null>(null);

  const intent: MemoryRetrievalIntent =
    workoutStatus === 'active' || workoutStatus === 'paused' || workoutStatus === 'resting'
      ? 'coaching'
      : workoutStatus === 'completed' || workoutStatus === 'cancelled'
        ? 'performance'
        : 'workout_prep';

  const relevantContext = useMemo(
    () => retrieveRelevantTrainerContext(records, intent),
    [records, intent],
  );

  return (
    <TrainerMemoryView
      records={records}
      relevantContext={relevantContext}
      error={error}
      onSavePreference={(category, value) => {
        const res = runManualSavePreference(category, value);
        setError(res.ok ? null : res.error);
      }}
      onDeletePreference={(category) => {
        const res = runManualDeletePreference(category);
        setError(res.ok ? null : res.error);
      }}
      onClearMemory={() => {
        const res = runManualClearPreferences();
        setError(res.ok ? null : res.error);
      }}
      onResolvePending={(id, decision) => {
        const res = runManualResolvePendingPreference(id, decision);
        setError(res.ok ? null : res.error);
      }}
    />
  );
}
