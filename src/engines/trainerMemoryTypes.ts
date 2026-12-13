import { z } from 'zod';
import { MAX_REST_SECONDS, MIN_REST_SECONDS } from './workoutLifecycle.js';

export const TRAINER_MEMORY_SCHEMA_VERSION = 1;
export const DEFAULT_LOCAL_PROFILE_ID = 'local-default';
export const MIN_WORKOUT_DURATION_MIN = 5;
export const MAX_WORKOUT_DURATION_MIN = 180;

export const TRAINER_MEMORY_CATEGORIES = [
  'fitness_goal',
  'experience_level',
  'equipment',
  'preferred_workout_duration_min',
  'preferred_rest_duration_sec',
  'coaching_style',
  'coaching_frequency',
] as const;

export type TrainerMemoryCategory = (typeof TRAINER_MEMORY_CATEGORIES)[number];

export const TRAINER_MEMORY_SOURCES = [
  'explicit_user',
  'measured_observation',
  'derived_insight',
  'suggested_preference',
] as const;

export type TrainerMemorySource = (typeof TRAINER_MEMORY_SOURCES)[number];

export const MEMORY_CONFIRMATION_STATUSES = [
  'pending',
  'confirmed',
  'dismissed',
] as const;

export type MemoryConfirmationStatus = (typeof MEMORY_CONFIRMATION_STATUSES)[number];

export const FitnessGoalValueSchema = z.enum([
  'general_fitness',
  'strength',
  'endurance',
  'consistency',
]);
export type FitnessGoalValue = z.infer<typeof FitnessGoalValueSchema>;

export const ExperienceLevelValueSchema = z.enum([
  'beginner',
  'intermediate',
  'advanced',
  'unspecified',
]);
export type ExperienceLevelValue = z.infer<typeof ExperienceLevelValueSchema>;

export const EquipmentItemSchema = z.enum([
  'bodyweight',
  'dumbbells',
  'resistance_bands',
]);
export type EquipmentItem = z.infer<typeof EquipmentItemSchema>;

export const EquipmentValueSchema = z
  .array(EquipmentItemSchema)
  .min(1)
  .max(3)
  .transform((items) => Array.from(new Set(items)).sort());
export type EquipmentValue = z.infer<typeof EquipmentValueSchema>;

export const WorkoutDurationMinValueSchema = z
  .number()
  .int()
  .min(MIN_WORKOUT_DURATION_MIN)
  .max(MAX_WORKOUT_DURATION_MIN);

export const RestDurationSecValueSchema = z
  .number()
  .int()
  .min(MIN_REST_SECONDS)
  .max(MAX_REST_SECONDS);

export const CoachingStyleValueSchema = z.enum([
  'concise',
  'detailed',
  'encouraging',
  'neutral',
]);
export type CoachingStyleValue = z.infer<typeof CoachingStyleValueSchema>;

export const CoachingFrequencyValueSchema = z.enum([
  'essential',
  'standard',
  'frequent',
]);
export type CoachingFrequencyValue = z.infer<typeof CoachingFrequencyValueSchema>;

export const CategoryValueSchemas = {
  fitness_goal: FitnessGoalValueSchema,
  experience_level: ExperienceLevelValueSchema,
  equipment: EquipmentValueSchema,
  preferred_workout_duration_min: WorkoutDurationMinValueSchema,
  preferred_rest_duration_sec: RestDurationSecValueSchema,
  coaching_style: CoachingStyleValueSchema,
  coaching_frequency: CoachingFrequencyValueSchema,
} as const;

export type TrainerMemoryValueMap = {
  fitness_goal: FitnessGoalValue;
  experience_level: ExperienceLevelValue;
  equipment: EquipmentValue;
  preferred_workout_duration_min: number;
  preferred_rest_duration_sec: number;
  coaching_style: CoachingStyleValue;
  coaching_frequency: CoachingFrequencyValue;
};

export type TrainerMemoryValue = TrainerMemoryValueMap[TrainerMemoryCategory];

const BaseMemoryFields = {
  id: z.string().min(1).max(120),
  profileId: z.literal(DEFAULT_LOCAL_PROFILE_ID),
  key: z.string().min(1).max(80),
  source: z.enum(TRAINER_MEMORY_SOURCES),
  confirmationStatus: z.enum(MEMORY_CONFIRMATION_STATUSES),
  reason: z.string().max(240).optional(),
  evidence: z.string().max(240).optional(),
  createdAtIso: z.string().min(1).max(40),
  updatedAtIso: z.string().min(1).max(40),
  lastUsedAtIso: z.string().min(1).max(40).nullable().optional(),
  schemaVersion: z.literal(TRAINER_MEMORY_SCHEMA_VERSION),
};

export const TrainerMemoryRecordSchema = z.discriminatedUnion('category', [
  z.object({
    ...BaseMemoryFields,
    category: z.literal('fitness_goal'),
    value: FitnessGoalValueSchema,
  }),
  z.object({
    ...BaseMemoryFields,
    category: z.literal('experience_level'),
    value: ExperienceLevelValueSchema,
  }),
  z.object({
    ...BaseMemoryFields,
    category: z.literal('equipment'),
    value: EquipmentValueSchema,
  }),
  z.object({
    ...BaseMemoryFields,
    category: z.literal('preferred_workout_duration_min'),
    value: WorkoutDurationMinValueSchema,
  }),
  z.object({
    ...BaseMemoryFields,
    category: z.literal('preferred_rest_duration_sec'),
    value: RestDurationSecValueSchema,
  }),
  z.object({
    ...BaseMemoryFields,
    category: z.literal('coaching_style'),
    value: CoachingStyleValueSchema,
  }),
  z.object({
    ...BaseMemoryFields,
    category: z.literal('coaching_frequency'),
    value: CoachingFrequencyValueSchema,
  }),
]);

export type TrainerMemoryRecord = z.infer<typeof TrainerMemoryRecordSchema>;

export const TrainerMemoryEnvelopeSchema = z.object({
  schemaVersion: z.literal(TRAINER_MEMORY_SCHEMA_VERSION),
  profileId: z.literal(DEFAULT_LOCAL_PROFILE_ID),
  records: z.array(TrainerMemoryRecordSchema).max(50),
});

export type TrainerMemoryEnvelope = z.infer<typeof TrainerMemoryEnvelopeSchema>;

export type MemoryRetrievalIntent =
  | 'workout_prep'
  | 'coaching'
  | 'performance'
  | 'general';

export interface RelevantTrainerMemoryContext {
  scope: 'current_browser_profile';
  intent: MemoryRetrievalIntent;
  confirmedCount: number;
  pendingSuggestionsCount: number;
  relevantConfirmed: Partial<Record<TrainerMemoryCategory, TrainerMemoryValue>>;
  coachingStyle: CoachingStyleValue | null;
  coachingFrequency: CoachingFrequencyValue | null;
  preferredRestSec: number | null;
  preferredWorkoutDurationMin: number | null;
}
