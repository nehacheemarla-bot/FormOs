import { CoachingDecisionEngine } from '../engines/coachingEngine';
import { CoachingVerificationEngine } from '../engines/coachingVerificationEngine';
import { MultiExerciseCoachingEngine } from '../engines/multiExerciseCoachingEngine';
import { SquatEngine } from '../engines/squatEngine';
import { createDefaultActionExecutor, type ActionExecutor } from '../features/agent/actionExecutor';
import { WorkoutContextBridge } from '../features/agent/workoutContextBridge';
import { speakBrowserUtterance } from '../features/voice/browserSpeechService';
import { VoiceCoachingDispatcher } from '../features/voice/voiceCoachingDispatcher';
import { VoiceSessionManager } from '../features/voice/voiceSessionManager';
import { AutoExerciseRecognizer } from '../ml/autoExerciseRecognizer';
import { useAppStore } from '../stores/appStore';

/**
 * Singleton diagnostic tracker ensuring FORMOS never constructs duplicate
 * persistent runtime controllers across nested mounts or route changes.
 */
class RuntimeRegistryTracker {
  private activeRuntimeId: string | null = null;
  private registrationCount = 0;

  acquire(candidateId: string): { accepted: boolean; activeRuntimeId: string } {
    if (this.activeRuntimeId !== null && this.activeRuntimeId !== candidateId) {
      return { accepted: false, activeRuntimeId: this.activeRuntimeId };
    }
    if (this.activeRuntimeId === null) {
      this.activeRuntimeId = candidateId;
      this.registrationCount += 1;
    }
    return { accepted: true, activeRuntimeId: this.activeRuntimeId };
  }

  release(runtimeId: string): void {
    if (this.activeRuntimeId === runtimeId) {
      this.activeRuntimeId = null;
    }
  }

  getActiveRuntimeId(): string | null {
    return this.activeRuntimeId;
  }

  getRegistrationCount(): number {
    return this.registrationCount;
  }

  resetForTests(): void {
    this.activeRuntimeId = null;
    this.registrationCount = 0;
  }
}

export const runtimeRegistry = new RuntimeRegistryTracker();

export interface HeadlessRuntimeBundle {
  runtimeId: string;
  squatEngine: SquatEngine;
  coachingEngine: CoachingDecisionEngine;
  multiCoachingEngine: MultiExerciseCoachingEngine;
  verificationEngine: CoachingVerificationEngine;
  autoRecognizer: AutoExerciseRecognizer;
  executor: ActionExecutor;
  voiceManager: VoiceSessionManager;
  contextBridge: WorkoutContextBridge;
  coachingDispatcher: VoiceCoachingDispatcher;
  dispose: () => void;
}

export interface CreateHeadlessRuntimeDeps {
  createVoiceManager?: () => VoiceSessionManager;
  createActionExecutor?: () => ActionExecutor;
  createContextBridge?: (manager: VoiceSessionManager) => WorkoutContextBridge;
  createCoachingDispatcher?: (manager: VoiceSessionManager) => VoiceCoachingDispatcher;
}

/**
 * Builds the non-DOM deterministic engine & agent runtime bundle owned by AppRuntimeProvider.
 * Isolated cleanly so automated tests can verify singleton identity and lifecycle continuity.
 */
export function createHeadlessRuntimeBundle(
  runtimeId: string,
  deps: CreateHeadlessRuntimeDeps = {},
): HeadlessRuntimeBundle {
  const squatEngine = new SquatEngine();
  const coachingEngine = new CoachingDecisionEngine();
  const multiCoachingEngine = new MultiExerciseCoachingEngine();
  const verificationEngine = new CoachingVerificationEngine();
  const autoRecognizer = new AutoExerciseRecognizer();
  const executor =
    deps.createActionExecutor?.() ??
    createDefaultActionExecutor(() => useAppStore.getState());

  const store = useAppStore.getState();

  const voiceManager =
    deps.createVoiceManager?.() ??
    new VoiceSessionManager({
      onStateChange: (nextVoiceState) => {
        const s = useAppStore.getState();
        s.setVoiceStatus(nextVoiceState);
        if (nextVoiceState === 'listening') {
          const pending = executor.getConfirmationGate().getPending();
          s.setAgentActivity(pending ? 'confirming_action' : 'listening');
        } else if (nextVoiceState === 'speaking') {
          s.setAgentActivity('thinking');
        } else if (nextVoiceState === 'disconnected' || nextVoiceState === 'error') {
          executor.getConfirmationGate().cancelPending();
          s.setPendingConfirmation(null);
          s.setAgentActivity('idle');
        }
      },
      onErrorChange: (error) => useAppStore.getState().setVoiceError(error),
      onTranscriptUpdate: (entries) => useAppStore.getState().setVoiceTranscript(entries),
      onUserSpeechTurn: (text, finished) => {
        const gate = executor.getConfirmationGate();
        const outcome = gate.evaluateUserTranscript(text, finished);
        const pending = gate.getPending();
        const s = useAppStore.getState();
        if (!pending) {
          s.setPendingConfirmation(null);
        } else {
          s.setPendingConfirmation({
            id: pending.id,
            toolName: pending.toolName,
            summary: pending.summary,
            expiresAtMs: pending.expiresAtMs,
          });
        }
        if (outcome === 'confirmed') {
          s.addDiagnostic({
            subsystem: 'tools',
            level: 'info',
            message: `User confirmed pending action (${pending?.toolName ?? 'action'}).`,
          });
        } else if (outcome === 'cancelled') {
          s.addDiagnostic({
            subsystem: 'tools',
            level: 'info',
            message: 'Pending action confirmation cancelled or cleared by user speech.',
          });
        }
      },
      onToolCall: async (call) => {
        const s = useAppStore.getState();
        s.setAgentActivity('requesting_action');
        s.addDiagnostic({
          subsystem: 'tools',
          level: 'info',
          message: `Gemini requested tool "${call.name}".`,
        });

        s.setAgentActivity('executing_action');
        const result = await executor.executeAsync(call.name, call.args);

        const latest = useAppStore.getState();
        latest.addToolLog({
          toolName: call.name,
          success: result.success,
          message: result.message,
          code: result.success ? undefined : result.code,
        });

        if (result.success) {
          latest.setAgentActivity('action_completed');
          latest.addDiagnostic({
            subsystem: 'tools',
            level: 'info',
            message: `Tool "${call.name}" succeeded: ${result.message}`,
          });
        } else if (result.code === 'CONFIRMATION_REQUIRED') {
          latest.setAgentActivity('confirming_action');
          latest.addDiagnostic({
            subsystem: 'tools',
            level: 'warn',
            message: `Confirmation required for "${call.name}".`,
          });
        } else {
          latest.setAgentActivity('action_failed');
          latest.addDiagnostic({
            subsystem: 'tools',
            level: 'warn',
            message: `Tool "${call.name}" failed (${result.code}): ${result.message}`,
          });
        }

        contextBridge.evaluate(true);
        return result;
      },
      onToolCancel: (ids) => {
        useAppStore.getState().addDiagnostic({
          subsystem: 'tools',
          level: 'warn',
          message: `Cancelled ${ids.length} pending tool call(s).`,
        });
      },
      onDiagnostic: (level, message) => store.addDiagnostic({ subsystem: 'voice', level, message }),
    });

  const contextBridge =
    deps.createContextBridge?.(voiceManager) ??
    new WorkoutContextBridge({
      throttleMs: 600,
      getSource: () => useAppStore.getState(),
      onPublish: (context) => {
        const sent = voiceManager.sendWorkoutContext(context);
        if (sent) {
          useAppStore.getState().setLastPublishedWorkoutContext(context);
        }
      },
    });

  const coachingDispatcher =
    deps.createCoachingDispatcher?.(voiceManager) ??
    new VoiceCoachingDispatcher({
      sendCue: (cue) => voiceManager.sendCoachingCue(cue),
      speakFallback: (event, callbacks) => {
        const res = speakBrowserUtterance(event.message, {
          onStart: callbacks.onStart,
          onEnd: callbacks.onComplete,
          onError: callbacks.onError,
        });
        return res.started;
      },
      interruptPlayback: () => voiceManager.interruptAudioPlayback(),
      onDeliveryLifecycle: (eventId, status, provider) => {
        useAppStore.getState().updateCoachingEventDeliveryStatus(eventId, status, provider);
      },
      onDelivered: (event) => {
        const s = useAppStore.getState();
        s.setLastSpokenCoachingEvent(event);
        s.recordCoachingDelivery({
          eventId: event.id,
          stage: 'voice_queued',
          channel: 'voice',
          timestampMs: Date.now(),
        });
        s.addDiagnostic({
          subsystem: 'voice',
          level: 'info',
          message: `Spoken coaching cue queued for delivery [${event.type}].`,
        });
      },
      onDiagnostic: (level, message) =>
        useAppStore.getState().addDiagnostic({ subsystem: 'voice', level, message }),
    });

  return {
    runtimeId,
    squatEngine,
    coachingEngine,
    multiCoachingEngine,
    verificationEngine,
    autoRecognizer,
    executor,
    voiceManager,
    contextBridge,
    coachingDispatcher,
    dispose: () => {
      contextBridge.stop();
      coachingDispatcher.clearQueue();
      executor.getConfirmationGate().cancelPending();
      useAppStore.getState().setPendingConfirmation(null);
      void voiceManager.disconnect();
      squatEngine.stopTracking();
      autoRecognizer.resetBuffer();
      runtimeRegistry.release(runtimeId);
    },
  };
}
