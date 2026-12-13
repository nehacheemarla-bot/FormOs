import { useEffect, useRef } from 'react';
import { Camera, CameraOff, FlipHorizontal2, RefreshCw } from 'lucide-react';
import { useCameraRuntime } from '../../app/AppRuntimeProvider';
import { useAppStore } from '../../stores/appStore';
import { canStartCamera, canStopCamera } from '../../features/camera/cameraLifecycle';
import { Badge, Button } from '../ui';

export interface CameraViewportProps {
  className?: string;
  compactControls?: boolean;
}

/**
 * Shared distraction-free webcam + MediaPipe skeleton overlay viewport.
 * Binds to the singleton AppRuntimeProvider stream and keeps video natural aspect ratio
 * (`h-auto w-full`) so canvas pose landmarks stay pixel-aligned with limbs.
 */
export function CameraViewport({ className = '', compactControls = false }: CameraViewportProps) {
  const poseEngine = useAppStore((s) => s.poseEngine);
  const poseTelemetry = useAppStore((s) => s.poseTelemetry);
  const {
    cameraStatus,
    cameraError,
    activeStream,
    mirrored,
    setMirrored,
    attachPreviewCanvas,
    startCamera,
    stopCamera,
    restartCamera,
    retryPoseModel,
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
      // Detach DOM preview element only; keep shared MediaStream tracks running.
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

  const trackingBadge =
    poseTelemetry.trackingStatus === 'tracking'
      ? { tone: 'success' as const, label: 'Tracking active' }
      : poseTelemetry.trackingStatus === 'tracking_lost'
        ? { tone: 'warning' as const, label: 'Tracking lost' }
        : { tone: 'neutral' as const, label: 'Tracking idle' };

  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      <div className="relative flex min-h-[300px] w-full items-center justify-center overflow-hidden rounded-[20px] border border-outline bg-surface-container-low">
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

        {/* Top-left compact camera & pose tracking pill */}
        <div className="absolute top-4 left-4 flex flex-wrap items-center gap-2">
          <Badge tone={cameraStatus === 'active' ? 'primary' : 'neutral'} dot pulseDot={cameraStatus === 'active'}>
            {cameraStatus === 'active' ? 'Camera active' : `Camera: ${cameraStatus}`}
          </Badge>
          {cameraStatus === 'active' && (
            <Badge tone={trackingBadge.tone}>{trackingBadge.label}</Badge>
          )}
        </div>

        {/* Top-right mirror & camera quick toggle */}
        <div className="absolute top-4 right-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMirrored((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-full border border-outline bg-surface/90 px-3 py-1.5 text-xs font-semibold text-on-surface-variant hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
            title="Toggle horizontal mirror"
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
            {mirrored ? 'Mirrored' : 'Normal'}
          </button>
        </div>

        {/* Contextual overlay when camera is not actively streaming */}
        {cameraStatus !== 'active' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-surface/90 p-6 text-center">
            <CameraOff className="h-9 w-9 text-muted" aria-hidden="true" />
            <div className="max-w-md space-y-1">
              <h3 className="font-headline text-lg font-semibold text-on-surface">
                {cameraStatus === 'requesting'
                  ? 'Waiting for camera permission'
                  : cameraStatus === 'error'
                    ? 'Camera unavailable'
                    : 'Enable camera for live exercise tracking'}
              </h3>
              <p className="text-sm text-on-surface-variant">
                {cameraError
                  ? cameraError.message
                  : 'Position yourself in clear full-body view following the exercise camera guide. Video stays on-device.'}
              </p>
              {poseEngine.error && (
                <p className="text-xs text-error">Pose model error: {poseEngine.error}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {canStart && (
                <Button
                  variant="primary"
                  onClick={() => void startCamera()}
                  icon={<Camera className="h-4 w-4" aria-hidden="true" />}
                >
                  Start Camera
                </Button>
              )}
              {cameraStatus === 'error' && (
                <Button
                  variant="secondary"
                  onClick={() => void restartCamera()}
                  icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                >
                  Retry Camera
                </Button>
              )}
              {poseEngine.modelStatus === 'error' && (
                <Button
                  variant="secondary"
                  onClick={retryPoseModel}
                  icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                >
                  Retry Pose Model
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {!compactControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span className="tabular-nums">
            Model: {poseEngine.modelStatus}
            {poseEngine.delegate ? ` (${poseEngine.delegate})` : ''} · {poseTelemetry.fps.toFixed(1)} fps
          </span>
          <div className="flex items-center gap-2">
            {canStop && (
              <Button size="sm" variant="ghost" onClick={stopCamera}>
                Turn Off Camera
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={cameraStatus === 'requesting' || cameraStatus === 'stopping'}
              onClick={() => void restartCamera()}
            >
              Restart Camera
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
