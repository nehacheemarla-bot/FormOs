import { z } from 'zod';
import { COACHING_EVENT_TYPES, type CoachingCategory, type CoachingEventType } from './coachingTypes';

export const VERIFICATION_LIFECYCLE_STATES = [
  'idle',
  'collecting_baseline',
  'awaiting_coaching_delivery',
  'collecting_post_coaching',
  'verified',
  'insufficient_data',
  'interrupted',
  'cancelled',
] as const;

export type CoachingVerificationLifecycleState = (typeof VERIFICATION_LIFECYCLE_STATES)[number];

export const COACHING_DELIVERY_STAGES = [
  'generated',
  'visual_presented',
  'voice_queued',
  'voice_playback_started',
  'voice_playback_completed',
] as const;

export type CoachingDeliveryStage = (typeof COACHING_DELIVERY_STAGES)[number];

export const CoachingDeliveryRecordSchema = z.object({
  eventId: z.string().min(1),
  stage: z.enum(COACHING_DELIVERY_STAGES),
  channel: z.enum(['visual', 'voice']),
  timestampMs: z.number().finite().nonnegative(),
});

export type CoachingDeliveryRecord = z.infer<typeof CoachingDeliveryRecordSchema>;

export const VerificationRepSampleSchema = z.object({
  repId: z.string().min(1),
  repNumber: z.number().int().positive(),
  sessionId: z.string().min(1),
  exerciseId: z.string().min(1),
  setNumber: z.number().int().positive(),
  durationMs: z.number().finite().positive(),
  confidence: z.number().min(0).max(1).nullable(),
  startedAtMs: z.number().finite().nullable(),
  completedAtMs: z.number().finite(),
});

export type VerificationRepSample = z.infer<typeof VerificationRepSampleSchema>;

export const TempoSummaryStatsSchema = z.object({
  sampleCount: z.number().int().positive(),
  meanMs: z.number().finite().positive(),
  populationStdDevMs: z.number().finite().nonnegative(),
  minMs: z.number().finite().positive(),
  maxMs: z.number().finite().positive(),
  rangeMs: z.number().finite().nonnegative(),
});

export type TempoSummaryStats = z.infer<typeof TempoSummaryStatsSchema>;

export const VERIFICATION_OUTCOMES = [
  'improved_consistency',
  'no_meaningful_change',
  'worsened_consistency',
  'insufficient_data',
  'interrupted',
] as const;

export type CoachingVerificationOutcome = (typeof VERIFICATION_OUTCOMES)[number];

export const CoachingVerificationConfigSchema = z.object({
  baselineSampleCount: z.number().int().min(3).max(20),
  postSampleCount: z.number().int().min(3).max(20),
  minConfidence: z.number().min(0).max(1),
  /** Configurable engineering heuristic for meaningful std-dev change (ms); not a clinical standard. */
  minStdDevChangeMs: z.number().finite().positive().max(10_000),
  stdDevEpsilonMs: z.number().finite().positive(),
  eligibleCategories: z.array(z.string().min(1)).min(1),
  eligibleEventTypes: z.array(z.enum(COACHING_EVENT_TYPES)).min(1),
});

export type CoachingVerificationConfig = z.infer<typeof CoachingVerificationConfigSchema>;

export const DEFAULT_VERIFICATION_CONFIG: CoachingVerificationConfig = {
  baselineSampleCount: 3,
  postSampleCount: 3,
  minConfidence: 0.5,
  minStdDevChangeMs: 100,
  stdDevEpsilonMs: 1e-6,
  eligibleCategories: ['tempo'],
  eligibleEventTypes: ['inconsistent_tempo'],
};

export const CoachingVerificationResultSchema = z.object({
  verificationId: z.string().min(1),
  sessionId: z.string().min(1),
  exerciseId: z.string().min(1),
  setNumber: z.number().int().positive(),
  coachingEventId: z.string().min(1),
  coachingCategory: z.string().min(1),
  coachingEventType: z.enum(COACHING_EVENT_TYPES),
  coachingInstruction: z.string().min(1),
  deliveryChannel: z.enum(['visual', 'voice']),
  deliveryStage: z.enum(COACHING_DELIVERY_STAGES),
  deliveryTimestampMs: z.number().finite().nonnegative(),
  metric: z.literal('tempo_consistency'),
  baselineRepIds: z.array(z.string().min(1)),
  postCoachingRepIds: z.array(z.string().min(1)),
  baselineMeasurementsMs: z.array(z.number().finite().positive()),
  postCoachingMeasurementsMs: z.array(z.number().finite().positive()),
  baselineStats: TempoSummaryStatsSchema.nullable(),
  postCoachingStats: TempoSummaryStatsSchema.nullable(),
  absoluteStdDevChangeMs: z.number().finite().nullable(),
  percentageStdDevReduction: z.number().finite().nullable(),
  outcome: z.enum(VERIFICATION_OUTCOMES),
  minStdDevChangeThresholdMs: z.number().finite().positive(),
  dataSufficiency: z.enum(['sufficient', 'insufficient', 'interrupted']),
  interruptionReason: z.string().nullable(),
  explanation: z.string().min(1),
  limitations: z.array(z.string().min(1)),
  createdAtIso: z.string().min(1),
  finalizedAtIso: z.string().min(1),
});

export type CoachingVerificationResult = z.infer<typeof CoachingVerificationResultSchema>;

export interface ActiveVerificationCoachingEvent {
  eventId: string;
  type: CoachingEventType;
  category: CoachingCategory;
  instruction: string;
  deliveryChannel: 'visual' | 'voice';
  deliveryStage: CoachingDeliveryStage;
  deliveryTimestampMs: number;
}

export interface CoachingVerificationSnapshot {
  state: CoachingVerificationLifecycleState;
  sessionId: string | null;
  exerciseId: string;
  setNumber: number;
  baselineSamples: VerificationRepSample[];
  postSamples: VerificationRepSample[];
  activeCoachingEvent: ActiveVerificationCoachingEvent | null;
  latestResult: CoachingVerificationResult | null;
  history: CoachingVerificationResult[];
  lastInterruptionReason: string | null;
}
