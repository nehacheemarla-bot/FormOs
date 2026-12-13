import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  Eye,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Repeat,
  Zap,
} from 'lucide-react';
import { getExerciseDefinition } from '../../exercises/exerciseRegistry';
import type { SupportedExerciseId } from '../../exercises/exerciseTypes';
import { getExercise3DAssetEntry } from '../three/exercise3DAssetManifest';
import type { ViewerCameraPreset } from '../three/Exercise3DCanvas';
import { Badge, Button, Card } from '../ui';

const LazyExercise3DCanvas = lazy(() => import('../three/Exercise3DCanvas'));

export function checkWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

class CanvasErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export interface Exercise3DViewerProps {
  exerciseId: SupportedExerciseId;
  referenceMediaUrl?: string | null;
  referenceAttribution?: string | null;
  lowPerformanceMode?: boolean;
  onToggleLowPerformanceMode?: () => void;
  defaultExpanded?: boolean;
  hidden?: boolean;
}

/**
 * Reusable lazy-loaded 3D Exercise Demonstration viewer with Orbit presets, speed controls,
 * hold/dynamic playback modes, low-performance disable switch, and honest 2D/instruction fallback.
 */
export function Exercise3DViewer({
  exerciseId,
  referenceMediaUrl = null,
  referenceAttribution = null,
  lowPerformanceMode = false,
  onToggleLowPerformanceMode,
  defaultExpanded = false,
  hidden = false,
}: Exercise3DViewerProps) {
  const def = getExerciseDefinition(exerciseId);
  const manifest = getExercise3DAssetEntry(exerciseId);

  const [playing, setPlaying] = useState(true);
  const [loop, setLoop] = useState(true);
  const [speed, setSpeed] = useState<0.5 | 1 | 1.5>(1);
  const [cameraPreset, setCameraPreset] = useState<ViewerCameraPreset>(() =>
    manifest.recommendedViewingAngle.startsWith('front') ? 'front' : 'side',
  );
  const [presetVersion, setPresetVersion] = useState(0);
  const [resetSignal, setResetSignal] = useState(0);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [webglSupported] = useState(() => checkWebGLSupport());
  const [pageHidden, setPageHidden] = useState(false);

  // Sync camera preset naturally when active exercise changes
  useEffect(() => {
    setCameraPreset(manifest.recommendedViewingAngle.startsWith('front') ? 'front' : 'side');
    setPresetVersion((v) => v + 1);
    setResetSignal((s) => s + 1);
  }, [exerciseId, manifest.recommendedViewingAngle]);

  // Pause rendering when browser tab or parent pane is hidden
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setPageHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const showFallback = !webglSupported || lowPerformanceMode;

  const fallbackNode = (
    <div className="flex h-full flex-col justify-between gap-3 p-4 text-xs text-on-surface-variant">
      <div className="flex items-center justify-between gap-2">
        <Badge tone="neutral">
          {lowPerformanceMode
            ? 'Low-performance mode (3D paused)'
            : referenceMediaUrl
              ? '2D GIF Reference (Not 3D)'
              : 'Guided Form Instructions'}
        </Badge>
        <span className="font-mono text-[11px] text-muted">
          Camera: {def.recommendedCameraOrientation.replace(/_/g, ' ')}
        </span>
      </div>

      {referenceMediaUrl ? (
        <div className="flex flex-col items-center gap-2">
          <img
            src={referenceMediaUrl}
            alt={`${def.displayName} 2D reference`}
            className="max-h-40 rounded-lg border border-outline bg-white/95 object-contain"
          />
          {referenceAttribution && (
            <p className="text-[11px] text-muted">{referenceAttribution}</p>
          )}
        </div>
      ) : (
        <ol className="list-decimal space-y-1 pl-4">
          {def.instructions.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      )}

      <p className="text-[11px] text-muted">{manifest.disclaimer}</p>
    </div>
  );

  return (
    <Card tone="low" padding="md" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-headline text-sm font-semibold text-on-surface">
              3D Form Reference · {def.displayName}
            </h3>
            <Badge tone="primary">{manifest.isHoldReference ? 'Reference Hold' : 'Looping 3D'}</Badge>
          </div>
          <p className="text-[11px] text-muted">
            Clip: {manifest.clipName} · {manifest.source} ({manifest.licence})
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {onToggleLowPerformanceMode && (
            <Button
              size="sm"
              variant="ghost"
              onClick={onToggleLowPerformanceMode}
              icon={<Zap className="h-3.5 w-3.5" />}
            >
              {lowPerformanceMode ? 'Enable 3D' : 'Low-Perf'}
            </Button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="rounded-lg border border-outline bg-surface p-1.5 text-on-surface-variant hover:text-on-surface"
            title={expanded ? 'Collapse 3D viewer' : 'Expand 3D viewer'}
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Stage container */}
      <div
        className={`w-full overflow-hidden rounded-2xl border border-outline bg-[#141614] transition-all ${
          expanded ? 'h-80 sm:h-96' : 'h-60 sm:h-64'
        }`}
      >
        {showFallback ? (
          fallbackNode
        ) : (
          <CanvasErrorBoundary fallback={fallbackNode}>
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-xs text-muted">
                  Loading interactive 3D trainer...
                </div>
              }
            >
              <LazyExercise3DCanvas
                exerciseId={exerciseId}
                playing={playing}
                loop={loop}
                speed={speed}
                cameraPreset={cameraPreset}
                presetVersion={presetVersion}
                resetSignal={resetSignal}
                pausedWhenHidden={hidden || pageHidden}
              />
            </Suspense>
          </CanvasErrorBoundary>
        )}
      </div>

      {/* Viewer Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            disabled={showFallback}
            onClick={() => setPlaying((p) => !p)}
            icon={playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          >
            {playing ? 'Pause' : 'Play'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={showFallback}
            onClick={() => {
              setResetSignal((s) => s + 1);
              setPlaying(true);
            }}
            icon={<RotateCcw className="h-3.5 w-3.5" />}
          >
            Restart
          </Button>
          <Button
            size="sm"
            variant={loop ? 'primary' : 'secondary'}
            disabled={showFallback}
            onClick={() => setLoop((l) => !l)}
            icon={<Repeat className="h-3.5 w-3.5" />}
          >
            Loop
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {([0.5, 1, 1.5] as const).map((rate) => (
            <button
              key={rate}
              type="button"
              disabled={showFallback}
              onClick={() => setSpeed(rate)}
              className={`rounded-md border px-2 py-1 font-mono text-[11px] font-semibold transition ${
                speed === rate
                  ? 'border-primary bg-primary/15 text-primary'
                  : 'border-outline bg-surface text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {rate}×
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(['front', 'side', 'reset'] as const).map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={showFallback}
              onClick={() => {
                setCameraPreset(preset);
                setPresetVersion((v) => v + 1);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-outline bg-surface px-2 py-1 text-[11px] text-on-surface-variant hover:text-on-surface"
            >
              {preset === 'reset' && <Eye className="h-3 w-3" />}
              {preset === 'front' ? 'Front' : preset === 'side' ? 'Side' : 'Reset'}
            </button>
          ))}
        </div>
      </div>

      <p className="text-[11px] text-muted">{manifest.disclaimer}</p>
    </Card>
  );
}
