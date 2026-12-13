import { Camera, Mic, MicOff, PhoneOff, RefreshCw, Server } from 'lucide-react';
import { useAppRuntime } from '../../app/AppRuntimeProvider';
import type { VoiceConnectionState } from '../../features/voice/voiceTypes';
import { Badge, Button, StatusIndicator, type BadgeTone, type StatusTone } from '../ui';

const VOICE_STATUS_TEXT: Record<VoiceConnectionState, string> = {
  disconnected: 'Gemini disconnected',
  requesting_permission: 'Requesting mic access',
  connecting: 'Connecting to Gemini Live',
  connected: 'Gemini connected',
  listening: 'Gemini listening',
  speaking: 'FORMOS speaking',
  reconnecting: 'Reconnecting Gemini',
  error: 'Gemini error',
};

function getVoiceTone(status: VoiceConnectionState): StatusTone {
  switch (status) {
    case 'listening':
    case 'connected':
      return 'success';
    case 'speaking':
      return 'primary';
    case 'requesting_permission':
    case 'connecting':
    case 'reconnecting':
      return 'warning';
    case 'error':
      return 'error';
    case 'disconnected':
      return 'neutral';
  }
}

function getWorkoutBadgeTone(status: string): BadgeTone {
  if (status === 'active') return 'primary';
  if (status === 'paused' || status === 'resting') return 'warning';
  if (status === 'completed') return 'success';
  if (status === 'cancelled') return 'error';
  return 'neutral';
}

export interface GlobalConnectionStatusViewProps {
  serverHealth: { status: 'unknown' | 'ok' | 'unreachable'; geminiConfigured: boolean };
  voiceStatus: VoiceConnectionState;
  voiceError: { message: string } | null;
  cameraStatus: 'idle' | 'requesting' | 'active' | 'stopping' | 'error';
  workoutStatus: string;
  onConnect: () => void;
  onDisconnect: () => void;
  onReconnect: () => void;
}

/**
 * Pure presentational connection status widget distinguishing backend health from live
 * Gemini WebSocket/mic and camera states honestly.
 */
export function GlobalConnectionStatusView({
  serverHealth,
  voiceStatus,
  voiceError,
  cameraStatus,
  workoutStatus,
  onConnect,
  onDisconnect,
  onReconnect,
}: GlobalConnectionStatusViewProps) {

  const isVoiceBusy =
    voiceStatus === 'requesting_permission' ||
    voiceStatus === 'connecting' ||
    voiceStatus === 'reconnecting';
  const isVoiceConnected =
    voiceStatus === 'connected' || voiceStatus === 'listening' || voiceStatus === 'speaking';
  const canConnect = voiceStatus === 'disconnected' || voiceStatus === 'error';

  const cameraLabel =
    cameraStatus === 'active'
      ? 'Camera active'
      : cameraStatus === 'requesting'
        ? 'Camera requesting'
        : cameraStatus === 'error'
          ? 'Camera error'
          : 'Camera inactive';

  const cameraTone: StatusTone =
    cameraStatus === 'active'
      ? 'success'
      : cameraStatus === 'error'
        ? 'error'
        : cameraStatus === 'requesting'
          ? 'warning'
          : 'neutral';

  return (
    <div className="flex flex-col gap-3 rounded-[16px] border border-outline bg-surface p-3.5">
      <div className="flex flex-col gap-1.5">
        <StatusIndicator
          tone={getVoiceTone(voiceStatus)}
          pulse={voiceStatus === 'listening' || voiceStatus === 'speaking' || isVoiceBusy}
          label={VOICE_STATUS_TEXT[voiceStatus]}
        />
        <StatusIndicator
          tone={cameraTone}
          pulse={cameraStatus === 'active'}
          label={cameraLabel}
        />
        <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <Server className="h-3 w-3" aria-hidden="true" />
            Backend: {serverHealth.status === 'ok' ? 'API ok' : serverHealth.status}
          </span>
          <Badge tone={getWorkoutBadgeTone(workoutStatus)}>
            {workoutStatus}
          </Badge>
        </div>
      </div>

      {voiceError && (
        <p className="rounded-lg border border-error/30 bg-error/10 px-2.5 py-1.5 text-[11px] text-error">
          {voiceError.message}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {canConnect && (
          <Button
            size="sm"
            variant="primary"
            className="flex-1"
            onClick={onConnect}
            icon={<Mic className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {voiceStatus === 'error' ? 'Retry Voice' : 'Connect Voice'}
          </Button>
        )}

        {(isVoiceConnected || isVoiceBusy) && (
          <Button
            size="sm"
            variant="danger"
            className="flex-1"
            onClick={onDisconnect}
            icon={<PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Disconnect
          </Button>
        )}

        {(isVoiceConnected || voiceStatus === 'error') && (
          <Button
            size="sm"
            variant="secondary"
            aria-label="Reconnect voice session"
            onClick={onReconnect}
            icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Reconnect
          </Button>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-outline-variant pt-2 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1">
          {voiceStatus === 'listening' ? (
            <Mic className="h-3 w-3 text-success" aria-hidden="true" />
          ) : (
            <MicOff className="h-3 w-3" aria-hidden="true" />
          )}
          Mic: {isVoiceConnected ? 'live' : 'off'}
        </span>
        <span className="inline-flex items-center gap-1">
          <Camera className="h-3 w-3" aria-hidden="true" />
          Vision: {cameraStatus === 'active' ? 'ready' : 'idle'}
        </span>
      </div>
    </div>
  );
}

/** Connected GlobalConnectionStatus binding shared AppRuntime state. */
export function GlobalConnectionStatus() {
  const { serverHealth, voice, camera, workoutRuntime } = useAppRuntime();
  return (
    <GlobalConnectionStatusView
      serverHealth={serverHealth}
      voiceStatus={voice.voiceStatus}
      voiceError={voice.voiceError}
      cameraStatus={camera.cameraStatus}
      workoutStatus={workoutRuntime.workout.status}
      onConnect={() => void voice.connect()}
      onDisconnect={() => void voice.disconnect()}
      onReconnect={() => void voice.reconnect()}
    />
  );
}
