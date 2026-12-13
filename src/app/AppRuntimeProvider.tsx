import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { computeKneeAnkleAlignment } from '../engines/poseGeometry';
import { defaultExerciseEngineRegistry } from '../engines/exerciseEngineRegistry';
import type { ExerciseTrackingEngine } from '../engines/exerciseEngineTypes';
import {
  getConfirmedPreference,
  mapCoachingFrequencyToEngine,
} from '../engines/trainerMemoryEngine';
import type { UnifiedLifecycleResult } from '../features/agent/workoutLifecycleActions';
import {
  runManualCancelWorkout,
  runManualEndWorkout,
  runManualExtendRest,
  runManualPauseWorkout,
  runManualResumeWorkout,
  runManualSkipRest,
  runManualStartRest,
  runManualStartWorkout,
} from '../features/agent/workoutLifecycleActions';
import type { CameraErrorInfo, CameraStatus } from '../features/camera/cameraLifecycle';
import { useCameraStream, type CameraResolution } from '../features/camera/useCameraStream';
import { computeAverageLandmarkVisibility, type PoseDelegate, type PoseModelStatus, type PoseTelemetrySnapshot } from '../features/pose/poseMetrics';
import { usePoseTracking } from '../features/pose/usePoseTracking';
import type {
  VoiceConnectionState,
  VoiceErrorInfo,
  VoiceTranscriptEntry,
} from '../features/voice/voiceTypes';
import {
  useAppStore,
  type AgentActivityState,
  type AgentToolLogEntry,
  type PendingConfirmationSummary,
  type ServerHealthStatus,
} from '../stores/appStore';
import type { PoseFrame, WorkoutState } from '../types/contracts';
import { buildApiUrl } from './runtimeConfig';
import {
  createHeadlessRuntimeBundle,
  runtimeRegistry,
  type HeadlessRuntimeBundle,
} from './runtimeRegistry';
import { AuthContext } from '../features/auth/AuthProvider';

export interface VoiceRuntimeValue {
  voiceStatus: VoiceConnectionState;
  voiceError: VoiceErrorInfo | null;
  voiceTranscript: VoiceTranscriptEntry[];
  agentActivity: AgentActivityState;
  pendingConfirmation: PendingConfirmationSummary | null;
  toolLogs: AgentToolLogEntry[];
  connect: () => Promise<boolean>;
  reconnect: () => Promise<boolean>;
  disconnect: () => Promise<void>;
  confirmPendingAction: () => void;
  cancelPendingAction: () => void;
}

export interface CameraRuntimeValue {
  cameraStatus: CameraStatus;
  cameraError: CameraErrorInfo | null;
  resolution: CameraResolution | null;
  activeStream: MediaStream | null;
  mirrored: boolean;
  setMirrored: (next: boolean | ((prev: boolean) => boolean)) => void;
  attachPreviewCanvas: (canvas: HTMLCanvasElement | null) => void;
  startCamera: () => Promise<boolean>;
  stopCamera: () => void;
  restartCamera: () => Promise<boolean>;
  retryPoseModel: () => void;
  subscribePoseFrames: (listener: (frame: PoseFrame, aspectRatio: number) => void) => () => void;
}

export interface WorkoutRuntimeValue {
  workout: WorkoutState;
  startWorkout: () => UnifiedLifecycleResult;
  pauseWorkout: () => UnifiedLifecycleResult;
  resumeWorkout: () => UnifiedLifecycleResult;
  endWorkout: () => UnifiedLifecycleResult;
  cancelWorkout: () => UnifiedLifecycleResult;
  startRest: (seconds?: number) => UnifiedLifecycleResult;
  extendRest: (additionalSeconds: number) => UnifiedLifecycleResult;
  skipRest: () => UnifiedLifecycleResult;
  resetSession: () => void;
}

export interface AppRuntimeValue {
  runtimeId: string;
  serverHealth: ServerHealthStatus;
  checkingServerHealth: boolean;
  refreshServerHealth: () => Promise<void>;
  voice: VoiceRuntimeValue;
  camera: CameraRuntimeValue;
  workoutRuntime: WorkoutRuntimeValue;
}

const AppRuntimeContext = createContext<AppRuntimeValue | null>(null);

let runtimeSeq = 0;

/**
 * Single authoritative runtime owner for FORMOS mounted once above the router.
 * Preserves exactly one VoiceSessionManager, WebSocket, microphone stream, webcam MediaStream,
 * MediaPipe PoseLandmarker lease, deterministic engines, and global rest timer across navigation.
 */
export function AppRuntimeProvider({ children }: { children: ReactNode }) {
  const existingParent = useContext(AppRuntimeContext);
  if (existingParent) {
    // Prevent nested provider mounts from ever spawning duplicate hardware or voice streams.
    return <>{children}</>;
  }

  return <AppRuntimeRoot>{children}</AppRuntimeRoot>;
}

function AppRuntimeRoot({ children }: { children: ReactNode }) {
  const auth = useContext(AuthContext);
  const runtimeIdRef = useRef<string | null>(null);
  if (!runtimeIdRef.current) {
    runtimeSeq += 1;
    runtimeIdRef.current = `formos-runtime-${runtimeSeq}`;
  }
  const runtimeId = runtimeIdRef.current;

  const bundleRef = useRef<HeadlessRuntimeBundle | null>(null);
  if (!bundleRef.current) {
    bundleRef.current = createHeadlessRuntimeBundle(runtimeId);
  }
  const bundle = bundleRef.current;

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mirrored, setMirrored] = useState(true);
  const [checkingServerHealth, setCheckingServerHealth] = useState(false);

  const serverHealth = useAppStore((s) => s.serverHealth);
  const workout = useAppStore((s) => s.workout);
  const poseEngine = useAppStore((s) => s.poseEngine);
  const coachingEnabled = useAppStore((s) => s.coachingEnabled);
  const trainerMemoryRecords = useAppStore((s) => s.trainerMemoryRecords);
  const squatSessionEpoch = useAppStore((s) => s.squatSessionEpoch);
  const voiceStatus = useAppStore((s) => s.voiceStatus);
  const voiceError = useAppStore((s) => s.voiceError);
  const voiceTranscript = useAppStore((s) => s.voiceTranscript);
  const agentActivity = useAppStore((s) => s.agentActivity);
  const pendingConfirmation = useAppStore((s) => s.pendingConfirmation);
  const toolLogs = useAppStore((s) => s.toolLogs);
  const poseTrackingStatus = useAppStore((s) => s.poseTelemetry.trackingStatus);

  const setServerHealth = useAppStore((s) => s.setServerHealth);
  const setCameraStatus = useAppStore((s) => s.setCameraStatus);
  const setPoseEngine = useAppStore((s) => s.setPoseEngine);
  const setPoseTelemetry = useAppStore((s) => s.setPoseTelemetry);
  const setSquatSnapshot = useAppStore((s) => s.setSquatSnapshot);
  const setEngineSnapshot = useAppStore((s) => s.setEngineSnapshot);
  const setAutoRecognition = useAppStore((s) => s.setAutoRecognition);
  const recordCoachingEvent = useAppStore((s) => s.recordCoachingEvent);
  const updateCoachingEventDeliveryStatus = useAppStore(
    (s) => s.updateCoachingEventDeliveryStatus,
  );
  const setVerificationSnapshot = useAppStore((s) => s.setVerificationSnapshot);
  const recordCoachingDelivery = useAppStore((s) => s.recordCoachingDelivery);
  const prepareWorkoutSession = useAppStore((s) => s.prepareWorkoutSession);
  const disarmReadyWorkout = useAppStore((s) => s.disarmReadyWorkout);
  const pauseWorkoutSession = useAppStore((s) => s.pauseWorkoutSession);
  const tickRestTimer = useAppStore((s) => s.tickRestTimer);
  const resetSquatSession = useAppStore((s) => s.resetSquatSession);
  const setPendingConfirmation = useAppStore((s) => s.setPendingConfirmation);
  const setAgentActivity = useAppStore((s) => s.setAgentActivity);
  const addDiagnostic = useAppStore((s) => s.addDiagnostic);

  const lastSquatEmitMsRef = useRef(0);
  const lastCoachEvalMsRef = useRef(0);
  const lastSquatStateRef = useRef<string>('idle');
  const lastValidRepsRef = useRef(0);
  const lastIncompleteRepsRef = useRef(0);
  const workoutStatusRef = useRef(workout.status);
  workoutStatusRef.current = workout.status;
  const activeExerciseEngineRef = useRef<ExerciseTrackingEngine | null>(null);
  const activeExerciseEngineIdRef = useRef<string | null>(null);
  const lastEngineEmitMsRef = useRef(0);
  const poseFrameSubscribersRef = useRef<Set<(frame: PoseFrame, aspectRatio: number) => void>>(
    new Set(),
  );

  const subscribePoseFrames = useCallback(
    (listener: (frame: PoseFrame, aspectRatio: number) => void) => {
      poseFrameSubscribersRef.current.add(listener);
      return () => {
        poseFrameSubscribersRef.current.delete(listener);
      };
    },
    [],
  );

  const logCameraDiagnostic = useCallback(
    (level: 'info' | 'warn' | 'error', message: string) => {
      addDiagnostic({ subsystem: 'camera', level, message });
    },
    [addDiagnostic],
  );

  const logPoseDiagnostic = useCallback(
    (level: 'info' | 'warn' | 'error', message: string) => {
      addDiagnostic({ subsystem: 'pose', level, message });
    },
    [addDiagnostic],
  );

  const {
    videoRef,
    activeStream,
    cameraStatus,
    cameraError,
    resolution,
    startCamera,
    stopCamera,
    restartCamera,
  } = useCameraStream({
    onDiagnostic: logCameraDiagnostic,
  });

  // Acquire singleton runtime lease; clean up cleanly on tab unload / root unmount.
  useEffect(() => {
    const acquired = runtimeRegistry.acquire(runtimeId);
    if (!acquired.accepted) {
      addDiagnostic({
        subsystem: 'environment',
        level: 'warn',
        message: `Blocked duplicate AppRuntime mount (${runtimeId}); active runtime is ${acquired.activeRuntimeId}.`,
      });
    }

    const handleBeforeUnload = () => {
      bundle.dispose();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      bundle.dispose();
    };
  }, [addDiagnostic, bundle, runtimeId]);

  // Synchronize camera readiness with authoritative workout lifecycle.
  useEffect(() => {
    setCameraStatus(cameraStatus);
    if (cameraStatus === 'active') {
      prepareWorkoutSession();
    } else {
      const currentStatus = useAppStore.getState().workout.status;
      if (currentStatus === 'ready') {
        disarmReadyWorkout();
      } else if (currentStatus === 'active' || currentStatus === 'resting') {
        pauseWorkoutSession(Date.now(), 'camera_disconnected');
      }
      const stoppedSnapshot = bundle.squatEngine.stopTracking();
      lastSquatStateRef.current = stoppedSnapshot.state;
      setSquatSnapshot(stoppedSnapshot);
      if (activeExerciseEngineRef.current) {
        setEngineSnapshot(activeExerciseEngineRef.current.stopTracking());
      }
    }
  }, [
    bundle,
    cameraStatus,
    poseEngine.modelStatus,
    setCameraStatus,
    setEngineSnapshot,
    setSquatSnapshot,
    prepareWorkoutSession,
    disarmReadyWorkout,
    pauseWorkoutSession,
  ]);

  // Lazily check optional local Random Forest model artifact once camera activates.
  useEffect(() => {
    if (cameraStatus === 'active') {
      void bundle.autoRecognizer.loadLazy().then((snap) => {
        setAutoRecognition(snap);
      });
    }
  }, [bundle, cameraStatus, setAutoRecognition]);

  // Ensure squat and multi-exercise engines stop tracking whenever workout leaves active state.
  useEffect(() => {
    if (workout.status !== 'active') {
      const stoppedSnapshot = bundle.squatEngine.stopTracking();
      if (lastSquatStateRef.current !== stoppedSnapshot.state) {
        lastSquatStateRef.current = stoppedSnapshot.state;
        setSquatSnapshot(stoppedSnapshot);
      }
      if (activeExerciseEngineRef.current) {
        setEngineSnapshot(activeExerciseEngineRef.current.pause());
      }
    } else if (activeExerciseEngineRef.current) {
      activeExerciseEngineRef.current.resume();
    }
  }, [bundle, workout.status, setEngineSnapshot, setSquatSnapshot]);

  // Safely dispose/reset any previous exercise engine when selected exerciseId changes.
  useEffect(() => {
    if (activeExerciseEngineRef.current && activeExerciseEngineIdRef.current !== workout.exerciseId) {
      activeExerciseEngineRef.current.stopTracking();
      activeExerciseEngineRef.current = null;
      activeExerciseEngineIdRef.current = null;
      setEngineSnapshot(null);
    }
  }, [setEngineSnapshot, workout.exerciseId]);

  // Sync trainer memory coaching frequency & visual toggle with CoachingDecisionEngine.
  useEffect(() => {
    const freqPref = getConfirmedPreference(trainerMemoryRecords, 'coaching_frequency');
    bundle.coachingEngine.updateConfig({
      enabled: coachingEnabled,
      feedbackFrequency: mapCoachingFrequencyToEngine(freqPref?.value ?? null),
    });
  }, [bundle, coachingEnabled, trainerMemoryRecords]);

  // Reset deterministic engines when a fresh session epoch starts.
  useEffect(() => {
    if (squatSessionEpoch === 0) return;
    const storeState = useAppStore.getState();
    const fresh = bundle.squatEngine.reset();
    bundle.coachingEngine.resetSession(storeState.workoutSessionId);
    bundle.multiCoachingEngine.reset();
    if (activeExerciseEngineRef.current) {
      const freshMulti = activeExerciseEngineRef.current.reset();
      setEngineSnapshot(freshMulti);
    } else {
      setEngineSnapshot(null);
    }
    bundle.verificationEngine.resetSession(
      storeState.workoutSessionId,
      storeState.workout.exerciseId,
    );
    setVerificationSnapshot(bundle.verificationEngine.getSnapshot());
    lastSquatStateRef.current = fresh.state;
    lastValidRepsRef.current = 0;
    lastIncompleteRepsRef.current = 0;
    lastSquatEmitMsRef.current = 0;
    lastEngineEmitMsRef.current = 0;
    lastCoachEvalMsRef.current = 0;
    setSquatSnapshot(fresh);
  }, [bundle, squatSessionEpoch, setEngineSnapshot, setSquatSnapshot, setVerificationSnapshot]);

  // Sync verification engine with workout transitions & camera loss.
  useEffect(() => {
    const storeState = useAppStore.getState();
    const prevSnapshot = storeState.verificationSnapshot;
    const changedResult = bundle.verificationEngine.syncWorkoutLifecycle({
      sessionId: storeState.workoutSessionId,
      exerciseId: workout.exerciseId,
      setNumber: workout.currentSet,
      workoutStatus: workout.status,
      trackingStatus:
        cameraStatus !== 'active' ? 'camera_disconnected' : poseTrackingStatus,
      timestampMs: Date.now(),
    });
    const nextVerification = bundle.verificationEngine.getSnapshot();
    if (
      changedResult ||
      nextVerification.state !== prevSnapshot.state ||
      nextVerification.sessionId !== prevSnapshot.sessionId
    ) {
      setVerificationSnapshot(nextVerification);
    }
  }, [
    bundle,
    workout.status,
    workout.currentSet,
    workout.exerciseId,
    cameraStatus,
    poseTrackingStatus,
    setVerificationSnapshot,
  ]);

  // Single authoritative rest-timer tick interval independent of active page route.
  useEffect(() => {
    if (workout.status !== 'resting') {
      return;
    }
    const timer = window.setInterval(() => {
      tickRestTimer(Date.now());
    }, 250);
    return () => window.clearInterval(timer);
  }, [workout.status, tickRestTimer]);

  // Non-rendering store subscription feeding WorkoutContextBridge & VoiceCoachingDispatcher.
  useEffect(() => {
    const bridge = bundle.contextBridge;
    const dispatcher = bundle.coachingDispatcher;

    const initialState = useAppStore.getState();
    dispatcher.syncLifecycle({
      sessionId: initialState.workoutSessionId,
      workoutStatus: initialState.workout.status,
      spokenCoachingEnabled: initialState.spokenCoachingEnabled,
      voiceStatus: initialState.voiceStatus,
    });

    const unsubscribe = useAppStore.subscribe((state, prevState) => {
      const contextChanged =
        state.cameraStatus !== prevState.cameraStatus ||
        state.poseTelemetry.trackingStatus !== prevState.poseTelemetry.trackingStatus ||
        state.squatSnapshot !== prevState.squatSnapshot ||
        state.engineSnapshot !== prevState.engineSnapshot ||
        state.coachingLatestEvent !== prevState.coachingLatestEvent ||
        state.verificationSnapshot !== prevState.verificationSnapshot ||
        state.trainerMemoryRecords !== prevState.trainerMemoryRecords ||
        state.memoryRevision !== prevState.memoryRevision ||
        state.workout.status !== prevState.workout.status ||
        state.workoutSessionId !== prevState.workoutSessionId ||
        state.squatSessionStartedAtMs !== prevState.squatSessionStartedAtMs ||
        state.squatSessionEndedAtMs !== prevState.squatSessionEndedAtMs ||
        state.squatSessionEpoch !== prevState.squatSessionEpoch ||
        state.workout.exerciseId !== prevState.workout.exerciseId;

      if (contextChanged) {
        bridge.evaluate(false);
      }

      const coachingLifecycleChanged =
        state.workoutSessionId !== prevState.workoutSessionId ||
        state.workout.status !== prevState.workout.status ||
        state.spokenCoachingEnabled !== prevState.spokenCoachingEnabled ||
        state.voiceStatus !== prevState.voiceStatus;

      if (coachingLifecycleChanged) {
        dispatcher.syncLifecycle({
          sessionId: state.workoutSessionId,
          workoutStatus: state.workout.status,
          spokenCoachingEnabled: state.spokenCoachingEnabled,
          voiceStatus: state.voiceStatus,
        });
      }

      if (
        state.coachingLatestEvent !== prevState.coachingLatestEvent &&
        state.coachingLatestEvent !== null
      ) {
        dispatcher.enqueue(state.coachingLatestEvent);
      }

      if (
        state.voiceStatus !== prevState.voiceStatus &&
        state.lastSpokenCoachingEvent !== null
      ) {
        const spokenId = state.lastSpokenCoachingEvent.id;
        if (state.voiceStatus === 'speaking') {
          state.updateCoachingEventDeliveryStatus(spokenId, 'playing', 'gemini_live');
          state.recordCoachingDelivery({
            eventId: spokenId,
            stage: 'voice_playback_started',
            channel: 'voice',
            timestampMs: Date.now(),
          });
        } else if (
          prevState.voiceStatus === 'speaking' &&
          (state.voiceStatus === 'listening' || state.voiceStatus === 'connected')
        ) {
          state.updateCoachingEventDeliveryStatus(spokenId, 'completed', 'gemini_live');
          state.recordCoachingDelivery({
            eventId: spokenId,
            stage: 'voice_playback_completed',
            channel: 'voice',
            timestampMs: Date.now(),
          });
        }
      }
    });

    return () => {
      unsubscribe();
      bridge.stop();
      dispatcher.clearQueue();
    };
  }, [bundle]);

  // Start or stop periodic WorkoutContextBridge updates based on voice session connectivity.
  useEffect(() => {
    const bridge = bundle.contextBridge;
    const isVoiceConnected =
      voiceStatus === 'connected' ||
      voiceStatus === 'listening' ||
      voiceStatus === 'speaking';

    if (isVoiceConnected) {
      bridge.start(true);
    } else if (voiceStatus === 'disconnected' || voiceStatus === 'error') {
      bridge.stop();
    }
  }, [bundle, voiceStatus]);

  const handleModelStatusChange = useCallback(
    (modelStatus: PoseModelStatus, delegate: PoseDelegate | null, error?: string) => {
      setPoseEngine({ modelStatus, delegate, error });
    },
    [setPoseEngine],
  );

  const handleTelemetryUpdate = useCallback(
    (snapshot: PoseTelemetrySnapshot) => {
      setPoseTelemetry(snapshot);
    },
    [setPoseTelemetry],
  );

  const handlePoseFrame = useCallback(
    (frame: PoseFrame, aspectRatio: number) => {
      if (poseFrameSubscribersRef.current.size > 0) {
        poseFrameSubscribersRef.current.forEach((listener) => {
          listener(frame, aspectRatio);
        });
      }

      // Lazy classifier check runs only if a trained JSON artifact was explicitly loaded.
      if (bundle.autoRecognizer.getSnapshot().modelStatus === 'ready') {
        const prevUpdated = bundle.autoRecognizer.getSnapshot().updatedAtMs;
        const nextRec = bundle.autoRecognizer.ingestPoseFrame(frame, aspectRatio);
        if (nextRec.updatedAtMs !== prevUpdated) {
          setAutoRecognition(nextRec);
        }
      }

      if (workoutStatusRef.current !== 'active') {
        return;
      }

      const storeSnapshot = useAppStore.getState();
      const activeExerciseId = storeSnapshot.workout.exerciseId;

      if (activeExerciseId !== 'bodyweight_squat') {
        if (
          !activeExerciseEngineRef.current ||
          activeExerciseEngineIdRef.current !== activeExerciseId
        ) {
          const created = defaultExerciseEngineRegistry.createEngine(activeExerciseId);
          if (!created.ok) {
            return;
          }
          activeExerciseEngineRef.current = created.engine;
          activeExerciseEngineIdRef.current = activeExerciseId;
          lastValidRepsRef.current = 0;
          lastIncompleteRepsRef.current = 0;
        }

        const engine = activeExerciseEngineRef.current;
        const next = engine.processFrame(frame, aspectRatio);
        const now = frame.timestampMs;
        const repChanged =
          next.validReps !== lastValidRepsRef.current ||
          next.incompleteReps !== lastIncompleteRepsRef.current;
        const throttleElapsed = now - lastEngineEmitMsRef.current >= 150;

        if (repChanged || throttleElapsed || next.movementState === 'tracking_lost') {
          lastValidRepsRef.current = next.validReps;
          lastIncompleteRepsRef.current = next.incompleteReps;
          lastEngineEmitMsRef.current = now;
          setEngineSnapshot(next);
        }

        if (repChanged || now - lastCoachEvalMsRef.current >= 250) {
          lastCoachEvalMsRef.current = now;
          const freqPref = getConfirmedPreference(
            storeSnapshot.trainerMemoryRecords,
            'coaching_frequency',
          );
          const coachEvent = bundle.multiCoachingEngine.evaluate({
            sessionId: storeSnapshot.workoutSessionId,
            workoutStatus: storeSnapshot.workout.status,
            timestampMs: Date.now(),
            sessionStartMs: storeSnapshot.squatSessionStartedAtMs,
            engineSnapshot: next,
            confidence: next.trackingConfidence,
            feedbackFrequency: mapCoachingFrequencyToEngine(freqPref?.value ?? null),
          });
          if (coachEvent) {
            const totalEvents = storeSnapshot.coachingStats.totalEvents + 1;
            const isCorrection = coachEvent.category === 'form_correction' || coachEvent.category === 'tracking';
            recordCoachingEvent(coachEvent, {
              ...storeSnapshot.coachingStats,
              totalEvents,
              correctionsCount: storeSnapshot.coachingStats.correctionsCount + (isCorrection ? 1 : 0),
              reinforcementsCount:
                storeSnapshot.coachingStats.reinforcementsCount +
                (coachEvent.category === 'reinforcement' ? 1 : 0),
              milestonesCount:
                storeSnapshot.coachingStats.milestonesCount +
                (coachEvent.category === 'milestone' ? 1 : 0),
            });
            recordCoachingDelivery({
              eventId: coachEvent.id,
              stage: 'visual_presented',
              channel: 'visual',
              timestampMs: Date.now(),
            });
            addDiagnostic({
              subsystem: 'pose',
              level: coachEvent.severity === 'critical' ? 'warn' : 'info',
              message: `Coach [${coachEvent.exerciseId ?? storeSnapshot.workout.exerciseId}:${coachEvent.type}]: ${coachEvent.message}`,
            });
          }
        }
        return;
      }

      const next = bundle.squatEngine.processFrame(frame, aspectRatio);
      const now = frame.timestampMs;
      const stateChanged = next.state !== lastSquatStateRef.current;
      const repChanged =
        next.validReps !== lastValidRepsRef.current ||
        next.incompleteReps !== lastIncompleteRepsRef.current;
      const throttleElapsed = now - lastSquatEmitMsRef.current >= 150;

      if (repChanged && next.validReps > lastValidRepsRef.current && next.latestTempo) {
        addDiagnostic({
          subsystem: 'pose',
          level: 'info',
          message: `Squat rep #${next.validReps} completed (${next.currentDepth ?? 'n/a'}, tempo ${next.latestTempo.notation}).`,
        });

        const storeState = useAppStore.getState();
        const latestRep = next.completedReps[0];
        if (storeState.workoutSessionId && latestRep) {
          const repConfidence = computeAverageLandmarkVisibility(frame.landmarks);
          bundle.verificationEngine.recordValidRepetition({
            repId: `${storeState.workoutSessionId}:rep:${latestRep.repNumber}`,
            repNumber: latestRep.repNumber,
            sessionId: storeState.workoutSessionId,
            exerciseId: storeState.workout.exerciseId,
            setNumber: storeState.workout.currentSet,
            durationMs: latestRep.tempo.totalMs,
            confidence: repConfidence,
            startedAtMs: latestRep.timestampMs - latestRep.tempo.totalMs,
            completedAtMs: latestRep.timestampMs,
          });
          setVerificationSnapshot(bundle.verificationEngine.getSnapshot());
        }
      }

      if (stateChanged || repChanged || throttleElapsed) {
        lastSquatStateRef.current = next.state;
        lastValidRepsRef.current = next.validReps;
        lastIncompleteRepsRef.current = next.incompleteReps;
        lastSquatEmitMsRef.current = now;
        setSquatSnapshot(next);
      }

      if (stateChanged || repChanged || now - lastCoachEvalMsRef.current >= 250) {
        lastCoachEvalMsRef.current = now;
        const storeState = useAppStore.getState();
        const confidence = computeAverageLandmarkVisibility(frame.landmarks);
        const kneeAlignment = frame.trackingOk
          ? computeKneeAnkleAlignment(frame, { imageAspectRatio: aspectRatio })
          : null;

        const coachEvent = bundle.coachingEngine.evaluate({
          sessionId: storeState.workoutSessionId,
          workoutStatus: storeState.workout.status,
          timestampMs: now,
          squatSnapshot: next,
          trackingStatus: frame.trackingOk ? 'tracking' : 'tracking_lost',
          confidence,
          kneeAlignment,
        });

        if (coachEvent) {
          recordCoachingEvent(coachEvent, bundle.coachingEngine.getStats());
          const visualDelivery = {
            eventId: coachEvent.id,
            stage: 'visual_presented' as const,
            channel: 'visual' as const,
            timestampMs: now,
          };
          recordCoachingDelivery(visualDelivery);
          bundle.verificationEngine.recordCoachingEventPresented(
            coachEvent,
            visualDelivery,
            now,
          );
          setVerificationSnapshot(bundle.verificationEngine.getSnapshot());
          addDiagnostic({
            subsystem: 'pose',
            level: coachEvent.severity === 'critical' ? 'warn' : 'info',
            message: `Coach [${coachEvent.type}]: ${coachEvent.message}`,
          });
        }
      }
    },
    [
      addDiagnostic,
      bundle,
      recordCoachingDelivery,
      recordCoachingEvent,
      setAutoRecognition,
      setEngineSnapshot,
      setSquatSnapshot,
      setVerificationSnapshot,
      updateCoachingEventDeliveryStatus,
    ],
  );

  const { retryModelLoad } = usePoseTracking({
    videoRef,
    canvasRef: previewCanvasRef,
    cameraStatus,
    mirrored,
    onModelStatusChange: handleModelStatusChange,
    onTelemetryUpdate: handleTelemetryUpdate,
    onPoseFrame: handlePoseFrame,
    onDiagnostic: logPoseDiagnostic,
  });

  const retryPoseModel = useCallback(() => {
    addDiagnostic({
      subsystem: 'pose',
      level: 'info',
      message: 'Retrying MediaPipe PoseLandmarker initialization...',
    });
    retryModelLoad();
  }, [addDiagnostic, retryModelLoad]);

  const recoverAndRestartCamera = useCallback(async () => {
    if (poseEngine.modelStatus === 'error') {
      retryPoseModel();
    }
    return restartCamera();
  }, [poseEngine.modelStatus, restartCamera, retryPoseModel]);

  const refreshServerHealth = useCallback(async () => {
    setCheckingServerHealth(true);
    try {
      const response = await fetch(buildApiUrl('/api/health'));
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = (await response.json()) as {
        status: string;
        geminiConfigured: boolean;
      };
      setServerHealth({
        status: payload.status === 'ok' ? 'ok' : 'unreachable',
        geminiConfigured: Boolean(payload.geminiConfigured),
        checkedAtIso: new Date().toISOString(),
      });
      addDiagnostic({
        subsystem: 'server',
        level: 'info',
        message: `Backend health ok (geminiConfigured=${Boolean(payload.geminiConfigured)}).`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      setServerHealth({
        status: 'unreachable',
        geminiConfigured: false,
        checkedAtIso: new Date().toISOString(),
        error: message,
      });
      addDiagnostic({
        subsystem: 'server',
        level: 'warn',
        message: `Backend health check failed: ${message}`,
      });
    } finally {
      setCheckingServerHealth(false);
    }
  }, [addDiagnostic, setServerHealth]);

  useEffect(() => {
    void refreshServerHealth();
  }, [refreshServerHealth]);

  const attachPreviewCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    previewCanvasRef.current = canvas;
  }, []);

  const connectVoice = useCallback(() => {
    return bundle.voiceManager.connect();
  }, [bundle]);

  const reconnectVoice = useCallback(() => {
    return bundle.voiceManager.reconnect();
  }, [bundle]);

  const disconnectVoice = useCallback(() => {
    bundle.contextBridge.stop();
    bundle.executor.getConfirmationGate().cancelPending();
    setPendingConfirmation(null);
    return bundle.voiceManager.disconnect();
  }, [bundle, setPendingConfirmation]);

  // Ensure account switches and sign-out release camera, mic, WebSocket, and active engines cleanly.
  useEffect(() => {
    if (!auth?.registerRuntimeCleanup) return;
    return auth.registerRuntimeCleanup(async () => {
      stopCamera();
      await disconnectVoice();
    });
  }, [auth, disconnectVoice, stopCamera]);

  // Auto-clear expired pending confirmations from global store banner after gate TTL.
  useEffect(() => {
    if (!pendingConfirmation) return;
    const remainingMs = Math.max(0, pendingConfirmation.expiresAtMs - Date.now());
    const timer = window.setTimeout(() => {
      const stillValid = bundle.executor.getConfirmationGate().getPending(Date.now());
      if (!stillValid) {
        setPendingConfirmation(null);
        setAgentActivity(voiceStatus === 'listening' ? 'listening' : 'idle');
        addDiagnostic({
          subsystem: 'tools',
          level: 'warn',
          message: `Confirmation expired for "${pendingConfirmation.toolName}".`,
        });
      }
    }, remainingMs + 25);
    return () => window.clearTimeout(timer);
  }, [addDiagnostic, bundle, pendingConfirmation, setAgentActivity, setPendingConfirmation, voiceStatus]);

  const confirmPendingAction = useCallback(() => {
    const gate = bundle.executor.getConfirmationGate();
    const confirmed = gate.grantConfirmation(pendingConfirmation?.id);
    if (confirmed) {
      addDiagnostic({
        subsystem: 'tools',
        level: 'info',
        message: `Manual UI confirmation granted for "${confirmed.toolName}".`,
      });
    } else if (pendingConfirmation) {
      setPendingConfirmation(null);
      setAgentActivity(voiceStatus === 'listening' ? 'listening' : 'idle');
      addDiagnostic({
        subsystem: 'tools',
        level: 'warn',
        message: `Pending confirmation for "${pendingConfirmation.toolName}" expired before approval.`,
      });
    }
  }, [addDiagnostic, bundle, pendingConfirmation, setAgentActivity, setPendingConfirmation, voiceStatus]);

  const cancelPendingAction = useCallback(() => {
    bundle.executor.getConfirmationGate().cancelPending();
    setPendingConfirmation(null);
    setAgentActivity(voiceStatus === 'listening' ? 'listening' : 'idle');
  }, [bundle, setAgentActivity, setPendingConfirmation, voiceStatus]);

  const workoutRuntime = useMemo<WorkoutRuntimeValue>(
    () => ({
      workout,
      startWorkout: runManualStartWorkout,
      pauseWorkout: () => runManualPauseWorkout(),
      resumeWorkout: runManualResumeWorkout,
      endWorkout: runManualEndWorkout,
      cancelWorkout: () => runManualCancelWorkout(),
      startRest: (seconds) => runManualStartRest(seconds),
      extendRest: runManualExtendRest,
      skipRest: runManualSkipRest,
      resetSession: () => resetSquatSession(Date.now()),
    }),
    [workout, resetSquatSession],
  );

  const voice = useMemo<VoiceRuntimeValue>(
    () => ({
      voiceStatus,
      voiceError,
      voiceTranscript,
      agentActivity,
      pendingConfirmation,
      toolLogs,
      connect: connectVoice,
      reconnect: reconnectVoice,
      disconnect: disconnectVoice,
      confirmPendingAction,
      cancelPendingAction,
    }),
    [
      voiceStatus,
      voiceError,
      voiceTranscript,
      agentActivity,
      pendingConfirmation,
      toolLogs,
      connectVoice,
      reconnectVoice,
      disconnectVoice,
      confirmPendingAction,
      cancelPendingAction,
    ],
  );

  const camera = useMemo<CameraRuntimeValue>(
    () => ({
      cameraStatus,
      cameraError,
      resolution,
      activeStream,
      mirrored,
      setMirrored,
      attachPreviewCanvas,
      startCamera,
      stopCamera,
      restartCamera: recoverAndRestartCamera,
      retryPoseModel,
      subscribePoseFrames,
    }),
    [
      cameraStatus,
      cameraError,
      resolution,
      activeStream,
      mirrored,
      attachPreviewCanvas,
      startCamera,
      stopCamera,
      recoverAndRestartCamera,
      retryPoseModel,
      subscribePoseFrames,
    ],
  );

  const contextValue = useMemo<AppRuntimeValue>(
    () => ({
      runtimeId,
      serverHealth,
      checkingServerHealth,
      refreshServerHealth,
      voice,
      camera,
      workoutRuntime,
    }),
    [
      runtimeId,
      serverHealth,
      checkingServerHealth,
      refreshServerHealth,
      voice,
      camera,
      workoutRuntime,
    ],
  );

  return (
    <AppRuntimeContext.Provider value={contextValue}>
      {/* Single authoritative video frame source kept alive across route transitions */}
      <video
        ref={videoRef}
        playsInline
        muted
        aria-hidden="true"
        className="pointer-events-none fixed -left-[9999px] h-px w-px opacity-0"
      />
      {children}
    </AppRuntimeContext.Provider>
  );
}

/** Retrieves the shared singleton AppRuntime context. Must be used under AppRuntimeProvider. */
export function useAppRuntime(): AppRuntimeValue {
  const ctx = useContext(AppRuntimeContext);
  if (!ctx) {
    throw new Error('useAppRuntime must be called within AppRuntimeProvider.');
  }
  return ctx;
}

/** Retrieves shared VoiceSessionManager + ActionExecutor + ConfirmationGate state/controls. */
export function useVoiceRuntime(): VoiceRuntimeValue {
  return useAppRuntime().voice;
}

/** Retrieves shared webcam MediaStream + PoseLandmarker preview attachment state/controls. */
export function useCameraRuntime(): CameraRuntimeValue {
  return useAppRuntime().camera;
}

/** Retrieves shared authoritative workout lifecycle actions & state. */
export function useWorkoutRuntime(): WorkoutRuntimeValue {
  return useAppRuntime().workoutRuntime;
}
