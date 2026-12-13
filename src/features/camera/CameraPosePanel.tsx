import { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  FlipHorizontal2,
  Gauge,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import { useCameraRuntime } from '../../app/AppRuntimeProvider';
import { useAppStore } from '../../stores/appStore';
import { canStartCamera, canStopCamera } from './cameraLifecycle';

/**
 * Diagnostic camera & MediaPipe pose preview panel consuming the singleton
 * AppRuntimeProvider camera stream and PoseLandmarker without owning separate instances.
 */
export function CameraPosePanel() {
  const poseEngine = useAppStore((s) => s.poseEngine);
  const poseTelemetry = useAppStore((s) => s.poseTelemetry);
  const {
    cameraStatus,
    cameraError,
    resolution,
    activeStream,
    mirrored,
    setMirrored,
    attachPreviewCanvas,
    startCamera,
    stopCamera,
    restartCamera,
  } = useCameraRuntime();

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const videoEl = previewVideoRef.current;
    if (!videoEl) return;
    videoEl.srcObject = activeStream;
    if (activeStream) {
      void videoEl.play().catch(() => undefined);
    }
    return () => {
      // Detach DOM preview element only; never stop shared MediaStream tracks on panel unmount.
      videoEl.srcObject = null;
    };
  }, [activeStream]);

  useEffect(() => {
    attachPreviewCanvas(previewCanvasRef.current);
    return () => {
      attachPreviewCanvas(null);
    };
  }, [attachPreviewCanvas]);

  const canStart = canStartCamera(cameraStatus);
  const canStop = canStopCamera(cameraStatus);

  const trackingBadgeColor =
    poseTelemetry.trackingStatus === 'tracking'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
      : poseTelemetry.trackingStatus === 'tracking_lost'
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
        : 'border-slate-700 bg-slate-800/80 text-slate-300';

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/70 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <Camera className="h-4 w-4 text-sky-400" />
            Webcam & MediaPipe Pose Tracking
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Local-only frame processing via shared singleton MediaPipe PoseLandmarker (VIDEO mode).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void startCamera()}
            disabled={!canStart}
            className="inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-600/20 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-600/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Camera className="h-3.5 w-3.5" />
            Start Camera
          </button>

          <button
            type="button"
            onClick={stopCamera}
            disabled={!canStop}
            className="inline-flex items-center gap-1.5 rounded border border-rose-500/40 bg-rose-600/20 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-600/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CameraOff className="h-3.5 w-3.5" />
            Stop Camera
          </button>

          <button
            type="button"
            onClick={() => void restartCamera()}
            disabled={cameraStatus === 'requesting' || cameraStatus === 'stopping'}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Restart Camera
          </button>

          <button
            type="button"
            onClick={() => setMirrored((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700"
            title="Toggle horizontal mirror"
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" />
            {mirrored ? 'Mirrored' : 'Unmirrored'}
          </button>
        </div>
      </div>

      {(cameraError || poseEngine.error) && (
        <div className="mt-4 flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-950/40 px-3 py-2.5 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="space-y-0.5">
            {cameraError && (
              <p>
                <span className="font-semibold">Camera ({cameraError.code}):</span>{' '}
                {cameraError.message}
              </p>
            )}
            {poseEngine.error && (
              <p>
                <span className="font-semibold">Pose Model:</span> {poseEngine.error}
              </p>
            )}
          </div>
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="relative flex min-h-[260px] w-full items-center justify-center overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
            <video
              ref={previewVideoRef}
              playsInline
              muted
              className={`block h-auto w-full ${mirrored ? '-scale-x-100' : ''} ${
                cameraStatus === 'active' ? 'opacity-100' : 'opacity-0'
              }`}
            />
            <canvas
              ref={previewCanvasRef}
              className="pointer-events-none absolute inset-0 h-full w-full"
            />
            {cameraStatus !== 'active' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-xs text-slate-400">
                <CameraOff className="h-7 w-7 text-slate-600" />
                <p>
                  {cameraStatus === 'requesting'
                    ? 'Waiting for browser webcam permission...'
                    : 'Camera inactive. Click "Start Camera" to request webcam permission.'}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-4">
          <div>
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
                <Gauge className="h-3.5 w-3.5 text-sky-400" />
                CV Diagnostics
              </h3>
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] ${trackingBadgeColor}`}
              >
                <UserCheck className="h-3 w-3" />
                {poseTelemetry.trackingStatus}
              </span>
            </div>

            <dl className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Camera status</dt>
                <dd className="font-mono text-slate-200">
                  {cameraStatus}
                  {resolution ? ` (${resolution.width}x${resolution.height})` : ''}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Pose model status</dt>
                <dd className="font-mono text-slate-200">
                  {poseEngine.modelStatus}
                  {poseEngine.delegate ? ` (${poseEngine.delegate})` : ''}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Detected people</dt>
                <dd className="font-mono text-slate-200">{poseTelemetry.detectedPeople}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Avg landmark visibility</dt>
                <dd className="font-mono text-slate-200">
                  {poseTelemetry.averageVisibility !== null
                    ? poseTelemetry.averageVisibility.toFixed(2)
                    : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Inference FPS</dt>
                <dd className="font-mono text-slate-200">
                  {poseTelemetry.fps.toFixed(1)} fps
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Frame processing time</dt>
                <dd className="font-mono text-slate-200">
                  {poseTelemetry.inferenceMs.toFixed(1)} ms
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Tracking status</dt>
                <dd className="font-mono text-slate-200">{poseTelemetry.trackingStatus}</dd>
              </div>
            </dl>
          </div>

          <p className="border-t border-slate-800 pt-3 text-[11px] text-slate-500">
            WASM served locally from <code>/wasm</code>; frames stay on-device.
          </p>
        </div>
      </div>
    </section>
  );
}
