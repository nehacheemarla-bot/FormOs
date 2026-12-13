import type { AgentActivityState } from '../../stores/appStore';
import type { VoiceConnectionState } from '../../features/voice/voiceTypes';
import type { WorkoutStatus } from '../../types/contracts';

export type TrainerOrbVisualState =
  | 'disconnected'
  | 'connecting'
  | 'idle'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'monitoring'
  | 'error';

export interface TrainerOrbStateInput {
  voiceStatus: VoiceConnectionState;
  agentActivity: AgentActivityState;
  workoutStatus: WorkoutStatus;
}

/**
 * Pure deterministic mapping from live Voice/Agent/Workout state to visual Orb state.
 * Never fabricates "thinking" or "listening" states when audio/tool telemetry does not support them.
 */
export function resolveTrainerOrbState({
  voiceStatus,
  agentActivity,
  workoutStatus,
}: TrainerOrbStateInput): { state: TrainerOrbVisualState; label: string } {
  if (voiceStatus === 'error') {
    return { state: 'error', label: 'Connection error' };
  }
  if (voiceStatus === 'reconnecting') {
    return { state: 'connecting', label: 'Reconnecting Gemini Live' };
  }
  if (voiceStatus === 'requesting_permission' || voiceStatus === 'connecting') {
    return { state: 'connecting', label: 'Connecting to Gemini Live' };
  }
  if (voiceStatus === 'disconnected') {
    return { state: 'disconnected', label: 'Disconnected' };
  }
  if (voiceStatus === 'speaking') {
    return { state: 'speaking', label: 'FORMOS speaking' };
  }
  if (
    agentActivity === 'requesting_action' ||
    agentActivity === 'executing_action'
  ) {
    return { state: 'processing', label: 'Executing validated action' };
  }
  if (workoutStatus === 'active') {
    return { state: 'monitoring', label: 'Monitoring live workout' };
  }
  if (voiceStatus === 'listening') {
    return { state: 'listening', label: 'Listening · Microphone active' };
  }
  return { state: 'idle', label: 'Connected · Ready' };
}

export interface TrainerOrbProps {
  voiceStatus: VoiceConnectionState;
  agentActivity: AgentActivityState;
  workoutStatus: WorkoutStatus;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<NonNullable<TrainerOrbProps['size']>, string> = {
  sm: 'h-14 w-14',
  md: 'h-32 w-32',
  lg: 'h-44 w-44',
};

/**
 * Restrained athletic AI Trainer Orb aligned to Stitch Overview SVG geometry and motion specs.
 */
export function TrainerOrb({
  voiceStatus,
  agentActivity,
  workoutStatus,
  size = 'lg',
}: TrainerOrbProps) {
  const { state, label } = resolveTrainerOrbState({
    voiceStatus,
    agentActivity,
    workoutStatus,
  });

  const strokeColor =
    state === 'error'
      ? '#FF6464'
      : state === 'disconnected'
        ? '#2C302C'
        : state === 'connecting'
          ? '#F5B84B'
          : '#C7F950';

  const containerFill =
    state === 'error'
      ? '#3A1515'
      : state === 'disconnected'
        ? '#171917'
        : state === 'connecting'
          ? '#33260C'
          : '#263500';

  const coreFill =
    state === 'error'
      ? '#FF6464'
      : state === 'disconnected'
        ? '#858985'
        : state === 'connecting'
          ? '#F5B84B'
          : '#C7F950';

  const showExpandRings =
    state === 'listening' || state === 'speaking' || state === 'monitoring';
  const coreAnimClass =
    state === 'speaking'
      ? 'orb-core-speak'
      : state === 'idle' || state === 'listening' || state === 'monitoring' || state === 'connecting'
        ? 'orb-core-pulse'
        : '';

  return (
    <div
      className={`relative flex items-center justify-center ${SIZE_CLASSES[size]}`}
      role="img"
      aria-label={`FORMOS trainer status: ${label}`}
      data-orb-state={state}
    >
      <svg viewBox="0 0 180 180" className="h-full w-full" aria-hidden="true">
        {showExpandRings && (
          <>
            <circle
              cx="90"
              cy="90"
              r="74"
              stroke={strokeColor}
              strokeOpacity="0.22"
              strokeWidth="1.5"
              fill="none"
              className="orb-ring-1"
            />
            <circle
              cx="90"
              cy="90"
              r="60"
              stroke={strokeColor}
              strokeOpacity="0.4"
              strokeWidth="1.5"
              fill="none"
              className="orb-ring-2"
            />
          </>
        )}

        {state === 'processing' && (
          <circle
            cx="90"
            cy="90"
            r="64"
            stroke="#C7F950"
            strokeOpacity="0.65"
            strokeWidth="2"
            strokeDasharray="36 18"
            fill="none"
            className="orb-orbit"
          />
        )}

        <circle
          cx="90"
          cy="90"
          r="42"
          fill={containerFill}
          stroke={strokeColor}
          strokeWidth="2"
          className={coreAnimClass}
        />
        <circle
          cx="90"
          cy="90"
          r={state === 'disconnected' ? 14 : 20}
          fill={coreFill}
          className={coreAnimClass}
        />
      </svg>
    </div>
  );
}
