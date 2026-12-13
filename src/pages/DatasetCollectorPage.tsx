import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  Lock,
  Play,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import { CameraViewport } from '../components/fitness/CameraViewport';
import {
  Badge,
  Button,
  Card,
  ConfirmationDialog,
  EmptyState,
  SectionHeader,
} from '../components/ui';
import { EXERCISE_CATALOGUE } from '../exercises/exerciseRegistry';
import type { CameraStatus } from '../features/camera/cameraLifecycle';
import type { PoseTelemetrySnapshot } from '../features/pose/poseMetrics';
import {
  PoseClipRecorder,
  type RecorderLiveStats,
} from '../ml/datasetCollectorEngine';
import {
  DATASET_PRIVACY_NOTICE,
  LocalStorageDatasetAdapter,
  ML_DATASET_STORAGE_KEY,
  parseDatasetImportPayload,
  serializeDatasetBundleJson,
  serializeDatasetClipsJsonl,
} from '../ml/datasetStorage';
import {
  CAMERA_ORIENTATION_VALUES,
  DATASET_SCHEMA_VERSION,
  DEFAULT_COLLECTION_TARGET_FPS,
  validateAnonymousParticipantId,
  type DatasetCameraOrientation,
  type RawRecordedClip,
} from '../ml/datasetTypes';
import {
  splitDatasetByParticipant,
  validateDatasetCollection,
  type DatasetValidationReport,
  type ParticipantSplitManifest,
} from '../ml/datasetValidation';
import {
  RECOGNITION_CLASS_LABELS,
  type RecognitionClassLabel,
} from '../ml/exerciseRecognitionTypes';
import {
  DEFAULT_TEMPORAL_WINDOW_CONFIG,
  EXPECTED_WINDOW_FEATURE_COUNT,
  serializeFeatureWindowsCsv,
  WINDOW_FEATURE_MANIFEST,
} from '../ml/temporalWindowing';
import { useAppStore } from '../stores/appStore';
import type { WorkoutStatus } from '../types/contracts';

export type CollectorPhase = 'idle' | 'countdown' | 'recording' | 'review';

export interface DatasetCollectorViewProps {
  workoutStatus: WorkoutStatus;
  cameraStatus: CameraStatus;
  poseTelemetry: PoseTelemetrySnapshot;
  participantId: string;
  exerciseId: RecognitionClassLabel;
  cameraOrientation: DatasetCameraOrientation;
  durationSec: number;
  countdownSec: number;
  targetFps: number;
  consentAccepted: boolean;
  collectorPhase: CollectorPhase;
  countdownRemainingSec: number;
  liveStats: RecorderLiveStats;
  pendingClip: RawRecordedClip | null;
  savedClips: RawRecordedClip[];
  validationReport: DatasetValidationReport;
  splitManifest: ParticipantSplitManifest;
  feedbackMessage: string | null;
  errorMessage: string | null;
  viewportNode: React.ReactNode;
  onChangeParticipantId: (value: string) => void;
  onChangeExerciseId: (value: RecognitionClassLabel) => void;
  onChangeCameraOrientation: (value: DatasetCameraOrientation) => void;
  onChangeDurationSec: (value: number) => void;
  onChangeCountdownSec: (value: number) => void;
  onToggleConsent: (accepted: boolean) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onCancelRecording: () => void;
  onSavePendingClip: () => void;
  onDiscardPendingClip: () => void;
  onDeleteSavedClip: (clipId: string) => void;
  onClearDataset: () => void;
  onExportRawJson: () => void;
  onExportRawJsonl: () => void;
  onExportWindowsCsv: () => void;
  onExportArtifactsJson: () => void;
  onImportPayload: (rawText: string) => void;
  onNavigate: (path: string) => void;
}

function formatClassDisplayName(label: RecognitionClassLabel): string {
  const match = EXERCISE_CATALOGUE.find((e) => e.exerciseId === label);
  if (match) return match.displayName;
  if (label === 'idle') return 'Idle (Stationary / Rest)';
  return 'Unknown (Out-of-Catalogue Movement)';
}

function getSuggestedOrientation(label: RecognitionClassLabel): DatasetCameraOrientation {
  const match = EXERCISE_CATALOGUE.find((e) => e.exerciseId === label);
  return match?.recommendedCameraOrientation ?? 'front_or_45_deg';
}

const DEFAULT_LIVE_STATS: RecorderLiveStats = {
  validFrameCount: 0,
  rejectedFrameCount: 0,
  rateLimitedFrameCount: 0,
  totalObservedFrames: 0,
  rejectionBreakdown: {
    tracking_lost: 0,
    missing_landmarks: 0,
    invalid_coordinates: 0,
    low_visibility: 0,
    non_monotonic_timestamp: 0,
    invalid_aspect_ratio: 0,
  },
  elapsedMs: 0,
  actualSampleRate: 0,
  lastTrackingConfidence: null,
};

function triggerTextDownload(filename: string, content: string, mimeType: string) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/**
 * Pure Stitch-aligned Developer ML Dataset Collection Laboratory (`DatasetCollectorView`).
 * Enforces explicit consent, anonymous IDs, active-workout lock, valid/rejected frame telemetry,
 * clip preview review, isolated localStorage persistence, and structured exports.
 */
export function DatasetCollectorView({
  workoutStatus,
  cameraStatus,
  poseTelemetry,
  participantId,
  exerciseId,
  cameraOrientation,
  durationSec,
  countdownSec,
  targetFps,
  consentAccepted,
  collectorPhase,
  countdownRemainingSec,
  liveStats,
  pendingClip,
  savedClips,
  validationReport,
  splitManifest,
  feedbackMessage,
  errorMessage,
  viewportNode,
  onChangeParticipantId,
  onChangeExerciseId,
  onChangeCameraOrientation,
  onChangeDurationSec,
  onChangeCountdownSec,
  onToggleConsent,
  onStartRecording,
  onStopRecording,
  onCancelRecording,
  onSavePendingClip,
  onDiscardPendingClip,
  onDeleteSavedClip,
  onClearDataset,
  onExportRawJson,
  onExportRawJsonl,
  onExportWindowsCsv,
  onExportArtifactsJson,
  onImportPayload,
  onNavigate,
}: DatasetCollectorViewProps) {
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const idValidation = validateAnonymousParticipantId(participantId);
  const workoutLockActive =
    workoutStatus === 'active' || workoutStatus === 'paused' || workoutStatus === 'resting';

  const canStartRecording =
    !workoutLockActive &&
    consentAccepted &&
    idValidation.valid &&
    cameraStatus === 'active' &&
    collectorPhase === 'idle' &&
    pendingClip === null;

  const progressPct =
    durationSec > 0
      ? Math.min(100, Math.round((liveStats.elapsedMs / (durationSec * 1000)) * 100))
      : 0;

  return (
    <div className="flex flex-col gap-6">
      <SectionHeader
        eyebrow="Developer ML Laboratory"
        title="Exercise Dataset Collector"
        description={`Schema v${DATASET_SCHEMA_VERSION} · Target ${targetFps} FPS · ${EXPECTED_WINDOW_FEATURE_COUNT} window features · Isolated storage (${ML_DATASET_STORAGE_KEY})`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => onNavigate('/diagnostics')}>
              Back to Diagnostics
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('/workouts')}>
              Exercise Library
            </Button>
          </div>
        }
      />

      {workoutLockActive && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm text-warning"
        >
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">
                Dataset collection locked during active/paused/resting workout ({workoutStatus})
              </p>
              <p className="text-xs text-warning/90">
                End or cancel your workout before recording ML dataset clips so live coaching and session history stay clean.
              </p>
            </div>
          </div>
          <Button size="sm" variant="secondary" onClick={() => onNavigate('/live')}>
            Return to Live Session
          </Button>
        </div>
      )}

      {/* Privacy & explicit participant consent banner */}
      <Card padding="md" className="border-primary/25 bg-surface-container-low">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              <h2 className="font-headline text-sm font-semibold text-on-surface">
                Participant Consent &amp; Biometric Privacy Guard
              </h2>
            </div>
            <Badge tone={consentAccepted ? 'success' : 'warning'}>
              {consentAccepted ? 'Consent recorded' : 'Consent required'}
            </Badge>
          </div>
          <p className="text-xs leading-relaxed text-on-surface-variant">
            {DATASET_PRIVACY_NOTICE} Dataset records remain completely isolated from workout logs and personal records. Only perform comfortable movements and rest whenever needed.
          </p>
          <label className="flex cursor-pointer items-start gap-2.5 text-xs font-medium text-on-surface">
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(e) => onToggleConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#C7F950]"
            />
            <span>
              I confirm the participant understands anonymized MediaPipe pose landmarks will be saved locally for FORMOS exercise classifier development and agrees to participate voluntarily.
            </span>
          </label>
        </div>
      </Card>

      {feedbackMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-xs font-medium text-primary">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedbackMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-danger/35 bg-danger/10 px-4 py-3 text-xs font-medium text-danger"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Camera + Recording Controls */}
      <section className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 flex flex-col gap-4">
          {viewportNode}

          {/* Real-time sampling & recording telemetry bar */}
          <Card padding="md" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-[11px] text-muted uppercase">Valid frames</p>
              <p className="font-metric text-xl font-bold text-primary">
                {liveStats.validFrameCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted uppercase">Rejected frames</p>
              <p className="font-metric text-xl font-bold text-warning">
                {liveStats.rejectedFrameCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted uppercase">Tracking quality</p>
              <p className="font-metric text-sm font-semibold text-on-surface">
                {poseTelemetry.trackingStatus === 'tracking' &&
                poseTelemetry.averageVisibility !== null
                  ? `${Math.round(poseTelemetry.averageVisibility * 100)}% visibility`
                  : poseTelemetry.trackingStatus}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted uppercase">Actual rate</p>
              <p className="font-metric text-sm font-semibold text-on-surface">
                {liveStats.actualSampleRate.toFixed(1)} Hz
              </p>
            </div>
          </Card>

          {(collectorPhase === 'countdown' || collectorPhase === 'recording') && (
            <Card padding="md" className="border-primary/40 bg-primary/5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-headline text-sm font-semibold text-on-surface">
                    {collectorPhase === 'countdown'
                      ? `Get ready — starting in ${countdownRemainingSec}s`
                      : `Recording "${formatClassDisplayName(exerciseId)}"... (${Math.round(
                          liveStats.elapsedMs / 1000,
                        )}s / ${durationSec}s)`}
                  </p>
                  <p className="text-xs text-on-surface-variant">
                    Frames downsampled strictly by real timestamps (~{targetFps} FPS max, no duplication).
                  </p>
                </div>
                <Badge tone="primary" pulseDot>
                  {collectorPhase === 'countdown' ? 'Countdown' : 'Recording'}
                </Badge>
              </div>
              {collectorPhase === 'recording' && (
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-container-high">
                  <div
                    className="h-full bg-primary transition-all duration-150"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              )}
            </Card>
          )}
        </div>

        <div className="lg:col-span-5 flex flex-col gap-4">
          <Card padding="md" className="flex flex-col gap-4">
            <h2 className="font-headline text-base font-semibold text-on-surface">
              Clip Capture Setup
            </h2>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="dataset-participant-id"
                className="text-xs font-medium text-on-surface-variant"
              >
                Anonymous Participant ID (e.g. p01, p02, p03, p04)
              </label>
              <input
                id="dataset-participant-id"
                type="text"
                value={participantId}
                disabled={collectorPhase !== 'idle'}
                onChange={(e) => onChangeParticipantId(e.target.value)}
                placeholder="p01"
                className="rounded-xl border border-outline bg-surface px-3 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none disabled:opacity-60"
              />
              {!idValidation.valid && (
                <p className="text-xs text-danger">{idValidation.error}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="dataset-exercise-label"
                className="text-xs font-medium text-on-surface-variant"
              >
                Exercise Class Label (10 exercises + idle / unknown)
              </label>
              <select
                id="dataset-exercise-label"
                value={exerciseId}
                disabled={collectorPhase !== 'idle'}
                onChange={(e) => onChangeExerciseId(e.target.value as RecognitionClassLabel)}
                className="rounded-xl border border-outline bg-surface px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none disabled:opacity-60"
              >
                {RECOGNITION_CLASS_LABELS.map((label) => (
                  <option key={label} value={label}>
                    {formatClassDisplayName(label)} ({label})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="dataset-orientation"
                  className="text-xs font-medium text-on-surface-variant"
                >
                  Camera Orientation
                </label>
                <select
                  id="dataset-orientation"
                  value={cameraOrientation}
                  disabled={collectorPhase !== 'idle'}
                  onChange={(e) =>
                    onChangeCameraOrientation(e.target.value as DatasetCameraOrientation)
                  }
                  className="rounded-xl border border-outline bg-surface px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none disabled:opacity-60"
                >
                  {CAMERA_ORIENTATION_VALUES.map((o) => (
                    <option key={o} value={o}>
                      {o.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="dataset-duration"
                  className="text-xs font-medium text-on-surface-variant"
                >
                  Clip Duration
                </label>
                <select
                  id="dataset-duration"
                  value={durationSec}
                  disabled={collectorPhase !== 'idle'}
                  onChange={(e) => onChangeDurationSec(Number(e.target.value))}
                  className="rounded-xl border border-outline bg-surface px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none disabled:opacity-60"
                >
                  <option value={5}>5 seconds</option>
                  <option value={10}>10 seconds (recommended)</option>
                  <option value={15}>15 seconds</option>
                  <option value={20}>20 seconds</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="dataset-countdown"
                className="text-xs font-medium text-on-surface-variant"
              >
                Pre-recording Countdown
              </label>
              <select
                id="dataset-countdown"
                value={countdownSec}
                disabled={collectorPhase !== 'idle'}
                onChange={(e) => onChangeCountdownSec(Number(e.target.value))}
                className="rounded-xl border border-outline bg-surface px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none disabled:opacity-60"
              >
                <option value={0}>0 seconds (immediate)</option>
                <option value={3}>3 seconds</option>
                <option value={5}>5 seconds (recommended)</option>
              </select>
            </div>

            {cameraStatus !== 'active' && (
              <p className="rounded-xl border border-outline bg-surface-container px-3 py-2 text-xs text-on-surface-variant">
                Enable the shared camera above before starting capture.
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {collectorPhase === 'idle' && (
                <Button
                  variant="primary"
                  onClick={onStartRecording}
                  disabled={!canStartRecording}
                  icon={<Play className="h-4 w-4" />}
                >
                  Start Recording
                </Button>
              )}
              {(collectorPhase === 'countdown' || collectorPhase === 'recording') && (
                <>
                  {collectorPhase === 'recording' && (
                    <Button
                      variant="primary"
                      onClick={onStopRecording}
                      icon={<Square className="h-4 w-4" />}
                    >
                      Stop &amp; Review
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    onClick={onCancelRecording}
                    icon={<XCircle className="h-4 w-4" />}
                  >
                    Cancel Recording
                  </Button>
                </>
              )}
            </div>
          </Card>

          {/* Pending clip quality review */}
          {pendingClip && (
            <Card padding="md" className="border-primary/40 bg-surface-container">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-headline text-sm font-semibold text-on-surface">
                  Clip Review Required
                </h3>
                <Badge tone={pendingClip.validFrameCount >= 15 ? 'success' : 'warning'}>
                  {pendingClip.validFrameCount >= 15 ? 'Window-ready' : 'Short / sparse'}
                </Badge>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <dt className="text-muted">Label / Participant</dt>
                  <dd className="font-mono text-on-surface">
                    {pendingClip.exerciseId} · {pendingClip.participantId}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Duration / Rate</dt>
                  <dd className="font-mono text-on-surface">
                    {(pendingClip.durationMs / 1000).toFixed(1)}s · {pendingClip.actualSampleRate} Hz
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Valid samples</dt>
                  <dd className="font-mono text-primary">{pendingClip.validFrameCount}</dd>
                </div>
                <div>
                  <dt className="text-muted">Rejected frames</dt>
                  <dd className="font-mono text-warning">{pendingClip.rejectedFrameCount}</dd>
                </div>
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={onSavePendingClip}
                  icon={<CheckCircle2 className="h-4 w-4" />}
                >
                  Save Clip
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={onDiscardPendingClip}
                  icon={<Trash2 className="h-4 w-4" />}
                >
                  Discard Clip
                </Button>
              </div>
            </Card>
          )}
        </div>
      </section>

      {/* Dataset Summary, Validation & Exports */}
      <section className="grid gap-6 lg:grid-cols-12">
        <Card padding="md" className="lg:col-span-7 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-headline text-base font-semibold text-on-surface">
              <Database className="h-4 w-4 text-primary" />
              Dataset Summary &amp; Quality Audit
            </h2>
            <Badge tone={validationReport.clipCount === 0 ? 'neutral' : 'primary'}>
              {validationReport.clipCount} clips · {validationReport.participantCount} participants
            </Badge>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-outline bg-surface p-3">
              <p className="text-[11px] text-muted">Valid samples</p>
              <p className="font-metric text-lg font-bold text-primary">
                {validationReport.validSampleCount}
              </p>
            </div>
            <div className="rounded-xl border border-outline bg-surface p-3">
              <p className="text-[11px] text-muted">Rejected frames</p>
              <p className="font-metric text-lg font-bold text-warning">
                {validationReport.rejectedSampleCount}
              </p>
            </div>
            <div className="rounded-xl border border-outline bg-surface p-3">
              <p className="text-[11px] text-muted">Feature windows</p>
              <p className="font-metric text-lg font-bold text-on-surface">
                {validationReport.featureWindowCount}
              </p>
            </div>
            <div className="rounded-xl border border-outline bg-surface p-3">
              <p className="text-[11px] text-muted">Features / window</p>
              <p className="font-metric text-lg font-bold text-on-surface">
                {validationReport.windowFeatureCount}
              </p>
            </div>
          </div>

          {/* Per-class clip distribution */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
              Per-Class Clip Counts (12 Labels)
            </h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {RECOGNITION_CLASS_LABELS.map((label) => {
                const count = validationReport.classDistribution[label] ?? 0;
                return (
                  <div
                    key={label}
                    className="flex items-center justify-between rounded-lg border border-outline bg-surface px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate font-mono text-on-surface-variant">{label}</span>
                    <span
                      className={`font-metric font-semibold ${
                        count > 0 ? 'text-primary' : 'text-muted'
                      }`}
                    >
                      {count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Per-participant distribution */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
              Per-Participant Clip Counts &amp; Split Status
            </h3>
            {Object.keys(validationReport.participantDistribution).length === 0 ? (
              <p className="text-xs text-muted">No recorded clips stored yet (0 real recordings).</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {Object.entries(validationReport.participantDistribution).map(([pid, count]) => {
                  const isTest = splitManifest.splits.test.participants.includes(pid);
                  return (
                    <Badge key={pid} tone={isTest ? 'warning' : 'neutral'}>
                      {pid}: {count} clips ({isTest ? 'held-out test' : 'train_dev'})
                    </Badge>
                  );
                })}
              </div>
            )}
          </div>

          {validationReport.warnings.length > 0 && (
            <div className="rounded-xl border border-outline bg-surface p-3 text-xs text-on-surface-variant">
              <p className="mb-1 flex items-center gap-1.5 font-semibold text-warning">
                <ShieldAlert className="h-3.5 w-3.5" />
                Validation Warnings
              </p>
              <ul className="list-disc space-y-0.5 pl-4">
                {validationReport.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        {/* Export / Import & Saved Clips */}
        <Card padding="md" className="lg:col-span-5 flex flex-col gap-4">
          <h2 className="font-headline text-base font-semibold text-on-surface">
            Export, Import &amp; Split Protocol
          </h2>
          <p className="text-xs text-on-surface-variant">
            Window config: {DEFAULT_TEMPORAL_WINDOW_CONFIG.windowDurationMs / 1000}s window ·{' '}
            {DEFAULT_TEMPORAL_WINDOW_CONFIG.windowStrideMs / 1000}s stride ·{' '}
            {DEFAULT_TEMPORAL_WINDOW_CONFIG.minValidSamplesPerWindow}+ valid frames/window. Splits are strictly grouped by participant ID.
          </p>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={savedClips.length === 0}
              onClick={onExportRawJson}
              icon={<Download className="h-3.5 w-3.5" />}
            >
              Export Raw JSON
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={savedClips.length === 0}
              onClick={onExportRawJsonl}
              icon={<FileJson className="h-3.5 w-3.5" />}
            >
              Export JSONL
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={validationReport.featureWindowCount === 0}
              onClick={onExportWindowsCsv}
              icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
            >
              Export Windows CSV
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={onExportArtifactsJson}
              icon={<FileJson className="h-3.5 w-3.5" />}
            >
              Export Manifest &amp; Report
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-outline-variant pt-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.jsonl,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((text) => {
                  onImportPayload(text);
                });
                e.target.value = '';
              }}
            />
            <Button
              size="sm"
              variant="secondary"
              onClick={() => fileInputRef.current?.click()}
              icon={<Upload className="h-3.5 w-3.5" />}
            >
              Import JSON / JSONL
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={savedClips.length === 0}
              onClick={() => setConfirmClearOpen(true)}
              icon={<Trash2 className="h-3.5 w-3.5 text-danger" />}
            >
              Clear Dataset
            </Button>
          </div>

          <div className="border-t border-outline-variant pt-3">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
              Stored Clips ({savedClips.length})
            </h3>
            {savedClips.length === 0 ? (
              <EmptyState
                title="No dataset clips stored"
                description="Record genuine consented clips using the shared webcam above, or import team JSON/JSONL bundles."
              />
            ) : (
              <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {savedClips.map((clip) => (
                  <li
                    key={clip.clipId}
                    className="flex items-center justify-between gap-2 rounded-xl border border-outline bg-surface px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono font-semibold text-on-surface">
                        {clip.exerciseId} · {clip.participantId}
                      </p>
                      <p className="text-[11px] text-muted">
                        {(clip.durationMs / 1000).toFixed(1)}s · {clip.validFrameCount} valid /{' '}
                        {clip.rejectedFrameCount} rejected
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedClip(clip.clipId)}
                      className="rounded-lg p-1.5 text-muted hover:bg-danger/10 hover:text-danger"
                      title="Delete clip"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </section>

      <ConfirmationDialog
        open={confirmClearOpen}
        title="Clear local ML dataset?"
        message="Removes all locally stored ML pose clips under formos.ml_dataset.v1. Workout history, personal records, recommendations, and trainer memory are unaffected."
        confirmLabel="Clear ML Dataset"
        destructive
        onConfirm={() => {
          onClearDataset();
          setConfirmClearOpen(false);
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}

/**
 * Container binding DatasetCollectorView strictly to AppRuntimeProvider's singleton camera/pose stream
 * and isolated LocalStorageDatasetAdapter.
 */
export function DatasetCollectorPage({
  onNavigate,
}: {
  onNavigate: (path: string) => void;
}) {
  const { camera } = useAppRuntime();
  const workoutStatus = useAppStore((s) => s.workout.status);
  const poseTelemetry = useAppStore((s) => s.poseTelemetry);
  const poseDelegate = useAppStore((s) => s.poseEngine.delegate);

  const storage = useMemo(() => new LocalStorageDatasetAdapter(), []);
  const [savedClips, setSavedClips] = useState<RawRecordedClip[]>(() => storage.loadClips());

  const [participantId, setParticipantId] = useState('p01');
  const [exerciseId, setExerciseId] = useState<RecognitionClassLabel>('bodyweight_squat');
  const [cameraOrientation, setCameraOrientation] =
    useState<DatasetCameraOrientation>('side_or_45_deg');
  const [durationSec, setDurationSec] = useState(10);
  const [countdownSec, setCountdownSec] = useState(3);
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [collectorPhase, setCollectorPhase] = useState<CollectorPhase>('idle');
  const [countdownRemainingSec, setCountdownRemainingSec] = useState(0);
  const [liveStats, setLiveStats] = useState<RecorderLiveStats>(DEFAULT_LIVE_STATS);
  const [pendingClip, setPendingClip] = useState<RawRecordedClip | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const recorderRef = useRef<PoseClipRecorder | null>(null);
  const unsubPoseRef = useRef<(() => void) | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const durationTimerRef = useRef<number | null>(null);

  const cleanupRecordingTimers = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (durationTimerRef.current !== null) {
      window.clearTimeout(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    if (unsubPoseRef.current) {
      unsubPoseRef.current();
      unsubPoseRef.current = null;
    }
  }, []);

  useEffect(() => cleanupRecordingTimers, [cleanupRecordingTimers]);

  const stopCaptureAndReview = useCallback(() => {
    cleanupRecordingTimers();
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (!rec) {
      setCollectorPhase('idle');
      return;
    }
    const finalized = rec.finalize();
    setLiveStats(rec.getLiveStats());
    setPendingClip(finalized);
    setCollectorPhase('review');
  }, [cleanupRecordingTimers]);

  // Safety guard: abort active capture immediately if workout starts.
  useEffect(() => {
    if (
      (workoutStatus === 'active' || workoutStatus === 'paused' || workoutStatus === 'resting') &&
      (collectorPhase === 'countdown' || collectorPhase === 'recording')
    ) {
      cleanupRecordingTimers();
      recorderRef.current = null;
      setCollectorPhase('idle');
      setErrorMessage('Recording cancelled automatically because workout session became active.');
    }
  }, [cleanupRecordingTimers, collectorPhase, workoutStatus]);

  const beginLiveFrameCapture = useCallback(() => {
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      const rec = new PoseClipRecorder({
        participantId,
        exerciseId,
        cameraOrientation,
        consentAccepted,
        targetSampleRateHz: DEFAULT_COLLECTION_TARGET_FPS,
        frameWidth: camera.resolution?.width,
        frameHeight: camera.resolution?.height,
        modelVersion: poseDelegate
          ? `mediapipe-pose-landmarker-lite-${poseDelegate.toLowerCase()}`
          : 'mediapipe-pose-landmarker-lite',
      });
      recorderRef.current = rec;
      setLiveStats(rec.getLiveStats());
      setCollectorPhase('recording');

      unsubPoseRef.current = camera.subscribePoseFrames((frame, aspectRatio) => {
        if (!recorderRef.current) return;
        recorderRef.current.ingestFrame(frame, aspectRatio);
        const stats = recorderRef.current.getLiveStats();
        setLiveStats(stats);
      });

      durationTimerRef.current = window.setTimeout(() => {
        stopCaptureAndReview();
      }, durationSec * 1000);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to start clip recorder.');
      setCollectorPhase('idle');
    }
  }, [
    camera,
    cameraOrientation,
    consentAccepted,
    durationSec,
    exerciseId,
    participantId,
    poseDelegate,
    stopCaptureAndReview,
  ]);

  const handleStartRecording = useCallback(() => {
    setErrorMessage(null);
    setFeedbackMessage(null);

    if (workoutStatus === 'active' || workoutStatus === 'paused' || workoutStatus === 'resting') {
      setErrorMessage('Cannot collect dataset clips while a workout is active, paused, or resting.');
      return;
    }
    if (!consentAccepted) {
      setErrorMessage('Confirm participant consent before starting recording.');
      return;
    }
    const check = validateAnonymousParticipantId(participantId);
    if (!check.valid) {
      setErrorMessage(check.error ?? 'Invalid participant ID.');
      return;
    }
    if (camera.cameraStatus !== 'active') {
      setErrorMessage('Activate the shared webcam before starting recording.');
      return;
    }

    if (countdownSec <= 0) {
      beginLiveFrameCapture();
      return;
    }

    setCollectorPhase('countdown');
    setCountdownRemainingSec(countdownSec);
    let remaining = countdownSec;
    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownTimerRef.current !== null) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        beginLiveFrameCapture();
      } else {
        setCountdownRemainingSec(remaining);
      }
    }, 1000);
  }, [
    beginLiveFrameCapture,
    camera.cameraStatus,
    consentAccepted,
    countdownSec,
    participantId,
    workoutStatus,
  ]);

  const handleCancelRecording = useCallback(() => {
    cleanupRecordingTimers();
    recorderRef.current = null;
    setLiveStats(DEFAULT_LIVE_STATS);
    setCollectorPhase('idle');
    setFeedbackMessage('Active recording discarded.');
  }, [cleanupRecordingTimers]);

  const handleExerciseChange = useCallback((nextId: RecognitionClassLabel) => {
    setExerciseId(nextId);
    setCameraOrientation(getSuggestedOrientation(nextId));
  }, []);

  const { report: validationReport, windows } = useMemo(
    () => validateDatasetCollection(savedClips),
    [savedClips],
  );

  const splitManifest = useMemo(
    () => splitDatasetByParticipant(savedClips, windows),
    [savedClips, windows],
  );

  const handleSavePendingClip = useCallback(() => {
    if (!pendingClip) return;
    const res = storage.saveClip(pendingClip);
    setSavedClips(res.clips);
    if (res.added) {
      setFeedbackMessage(
        `Saved ${pendingClip.exerciseId} clip (${pendingClip.validFrameCount} valid samples).`,
      );
      setPendingClip(null);
      setCollectorPhase('idle');
    } else {
      setErrorMessage(res.reason ?? 'Could not save clip.');
    }
  }, [pendingClip, storage]);

  const handleDiscardPendingClip = useCallback(() => {
    setPendingClip(null);
    setLiveStats(DEFAULT_LIVE_STATS);
    setCollectorPhase('idle');
    setFeedbackMessage('Pending clip discarded.');
  }, []);

  const handleDeleteSavedClip = useCallback(
    (clipId: string) => {
      const next = storage.deleteClip(clipId);
      setSavedClips(next);
      setFeedbackMessage('Removed clip from local dataset.');
    },
    [storage],
  );

  const handleClearDataset = useCallback(() => {
    storage.clearAll();
    setSavedClips([]);
    setFeedbackMessage('Cleared local ML dataset (formos.ml_dataset.v1).');
  }, [storage]);

  const handleImportPayload = useCallback(
    (rawText: string) => {
      setErrorMessage(null);
      setFeedbackMessage(null);
      const parsed = parseDatasetImportPayload(rawText, { rejectSynthetic: true });
      if (!parsed.ok) {
        setErrorMessage(parsed.error);
        return;
      }
      const res = storage.importClips(parsed.clips);
      setSavedClips(res.clips);
      setFeedbackMessage(
        `Imported ${res.importedCount} clip(s); skipped ${res.skippedDuplicates.length} duplicate(s).`,
      );
    },
    [storage],
  );

  const handleExportRawJson = useCallback(() => {
    const content = serializeDatasetBundleJson(savedClips);
    triggerTextDownload(
      `formos_raw_dataset_${new Date().toISOString().slice(0, 10)}.json`,
      content,
      'application/json',
    );
  }, [savedClips]);

  const handleExportRawJsonl = useCallback(() => {
    const content = serializeDatasetClipsJsonl(savedClips);
    triggerTextDownload(
      `formos_raw_clips_${new Date().toISOString().slice(0, 10)}.jsonl`,
      content,
      'application/x-ndjson',
    );
  }, [savedClips]);

  const handleExportWindowsCsv = useCallback(() => {
    const csv = serializeFeatureWindowsCsv(windows);
    triggerTextDownload(
      `formos_feature_windows_${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv',
    );
  }, [windows]);

  const handleExportArtifactsJson = useCallback(() => {
    const manifestPayload = {
      schemaVersion: DATASET_SCHEMA_VERSION,
      windowConfig: DEFAULT_TEMPORAL_WINDOW_CONFIG,
      featureCount: EXPECTED_WINDOW_FEATURE_COUNT,
      featureNames: WINDOW_FEATURE_MANIFEST,
      validationReport,
      splitManifest,
    };
    triggerTextDownload(
      `formos_dataset_artifacts_${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(manifestPayload, null, 2),
      'application/json',
    );
  }, [splitManifest, validationReport]);

  return (
    <DatasetCollectorView
      workoutStatus={workoutStatus}
      cameraStatus={camera.cameraStatus}
      poseTelemetry={poseTelemetry}
      participantId={participantId}
      exerciseId={exerciseId}
      cameraOrientation={cameraOrientation}
      durationSec={durationSec}
      countdownSec={countdownSec}
      targetFps={DEFAULT_COLLECTION_TARGET_FPS}
      consentAccepted={consentAccepted}
      collectorPhase={collectorPhase}
      countdownRemainingSec={countdownRemainingSec}
      liveStats={liveStats}
      pendingClip={pendingClip}
      savedClips={savedClips}
      validationReport={validationReport}
      splitManifest={splitManifest}
      feedbackMessage={feedbackMessage}
      errorMessage={errorMessage}
      viewportNode={<CameraViewport />}
      onChangeParticipantId={setParticipantId}
      onChangeExerciseId={handleExerciseChange}
      onChangeCameraOrientation={setCameraOrientation}
      onChangeDurationSec={setDurationSec}
      onChangeCountdownSec={setCountdownSec}
      onToggleConsent={setConsentAccepted}
      onStartRecording={handleStartRecording}
      onStopRecording={stopCaptureAndReview}
      onCancelRecording={handleCancelRecording}
      onSavePendingClip={handleSavePendingClip}
      onDiscardPendingClip={handleDiscardPendingClip}
      onDeleteSavedClip={handleDeleteSavedClip}
      onClearDataset={handleClearDataset}
      onExportRawJson={handleExportRawJson}
      onExportRawJsonl={handleExportRawJsonl}
      onExportWindowsCsv={handleExportWindowsCsv}
      onExportArtifactsJson={handleExportArtifactsJson}
      onImportPayload={handleImportPayload}
      onNavigate={onNavigate}
    />
  );
}
