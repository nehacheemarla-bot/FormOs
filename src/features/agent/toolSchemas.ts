import { z } from 'zod';
import { TRAINER_MEMORY_CATEGORIES } from '../../engines/trainerMemoryTypes.js';
import { SUPPORTED_EXERCISE_IDS } from '../../exercises/exerciseTypes.js';

export const REGISTERED_TOOL_NAMES = [
  'start_workout',
  'pause_workout',
  'resume_workout',
  'end_workout',
  'cancel_workout',
  'start_rest_timer',
  'extend_rest_timer',
  'skip_rest_timer',
  'get_workout_status',
  'get_coaching_verification',
  'get_personal_records',
  'get_workout_history',
  'save_workout_note',
  'get_latest_workout_recommendation',
  'explain_workout_recommendation',
  'get_recommendation_analytics',
  'approve_workout_recommendation',
  'dismiss_workout_recommendation',
  'get_trainer_memory',
  'save_trainer_preference',
  'delete_trainer_preference',
  'list_available_exercises',
  'select_exercise',
  'get_exercise_instructions',
  'update_hold_target',
] as const;

export type RegisteredToolName = (typeof REGISTERED_TOOL_NAMES)[number];

export const ToolArgumentSchemas = {
  start_workout: z.object({
    workout_type: z.enum(['squat', ...SUPPORTED_EXERCISE_IDS]).optional().default('squat'),
    user_confirmed: z.boolean(),
  }),
  pause_workout: z.object({
    reason: z.string().trim().min(1).max(160).optional(),
  }),
  resume_workout: z.object({
    user_confirmed: z.boolean(),
  }),
  end_workout: z.object({
    user_confirmed: z.boolean(),
  }),
  cancel_workout: z.object({
    user_confirmed: z.boolean(),
    reason: z.string().trim().min(1).max(160).optional(),
  }),
  start_rest_timer: z.object({
    seconds: z.number().int().min(5).max(600).optional(),
    reason: z.string().trim().min(1).max(160).optional(),
  }),
  extend_rest_timer: z.object({
    additional_seconds: z.number().int().min(5).max(300),
  }),
  skip_rest_timer: z.object({}),
  get_workout_status: z.object({}),
  get_coaching_verification: z.object({}),
  get_personal_records: z.object({
    metric: z.enum(['max_repetitions', 'best_session', 'best_squat_depth', 'longest_hold_sec']),
    exercise_id: z.enum(SUPPORTED_EXERCISE_IDS).optional(),
  }),
  get_workout_history: z.object({
    limit: z.number().int().min(1).max(20),
  }),
  save_workout_note: z.object({
    note: z.string().trim().min(1).max(300),
    session_id: z.string().trim().min(1).max(100).optional(),
  }),
  get_latest_workout_recommendation: z.object({}),
  explain_workout_recommendation: z.object({
    recommendation_id: z.string().trim().min(1).max(160).optional(),
  }),
  get_recommendation_analytics: z.object({}),
  approve_workout_recommendation: z.object({
    recommendation_id: z.string().trim().min(1).max(160),
    user_confirmed: z.boolean(),
  }),
  dismiss_workout_recommendation: z.object({
    recommendation_id: z.string().trim().min(1).max(160),
    user_confirmed: z.boolean(),
  }),
  get_trainer_memory: z.object({
    category: z.enum(TRAINER_MEMORY_CATEGORIES).optional(),
    intent: z.enum(['workout_prep', 'coaching', 'performance', 'general']).optional(),
  }),
  save_trainer_preference: z.object({
    category: z.enum(TRAINER_MEMORY_CATEGORIES),
    value: z.union([
      z.string().trim().min(1).max(80),
      z.number().finite(),
      z.array(z.string().trim().min(1).max(40)).min(1).max(3),
    ]),
    user_confirmed: z.boolean(),
  }),
  delete_trainer_preference: z.object({
    category: z.enum(TRAINER_MEMORY_CATEGORIES).optional(),
    clear_all: z.boolean().optional(),
    user_confirmed: z.boolean(),
  }),
  list_available_exercises: z.object({}),
  select_exercise: z.object({
    exercise_id: z.enum(SUPPORTED_EXERCISE_IDS),
    user_confirmed: z.boolean().optional().default(false),
  }),
  get_exercise_instructions: z.object({
    exercise_id: z.enum(SUPPORTED_EXERCISE_IDS).optional(),
  }),
  update_hold_target: z.object({
    hold_seconds: z.number().int().min(10).max(300),
  }),
} as const;

export type ToolArgsMap = {
  [K in RegisteredToolName]: z.infer<(typeof ToolArgumentSchemas)[K]>;
};

export type ToolErrorCode =
  | 'UNKNOWN_TOOL'
  | 'INVALID_ARGUMENTS'
  | 'WORKOUT_NOT_FOUND'
  | 'WORKOUT_ALREADY_ACTIVE'
  | 'WORKOUT_ALREADY_PAUSED'
  | 'WORKOUT_NOT_PAUSED'
  | 'WORKOUT_NOT_ACTIVE'
  | 'WORKOUT_ALREADY_FINISHED'
  | 'REST_ALREADY_ACTIVE'
  | 'REST_NOT_ACTIVE'
  | 'INVALID_TRANSITION'
  | 'CONFIRMATION_REQUIRED'
  | 'CONFIRMATION_EXPIRED'
  | 'SESSION_MISMATCH'
  | 'TRACKING_UNAVAILABLE'
  | 'PERSISTENCE_FAILED'
  | 'TOOL_EXECUTION_FAILED'
  | 'RECOMMENDATION_NOT_FOUND'
  | 'RECOMMENDATION_ALREADY_RESOLVED'
  | 'RECOMMENDATION_SUPERSEDED'
  | 'WORKOUT_ACTIVE_TARGET_LOCKED'
  | 'ANALYTICS_UNAVAILABLE'
  | 'MEMORY_NOT_FOUND';

export interface ToolExecutionSuccess<TData = Record<string, unknown>> {
  success: true;
  tool: RegisteredToolName;
  message: string;
  data: TData;
}

export interface ToolExecutionFailure {
  success: false;
  tool: string;
  code: ToolErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export type ToolExecutionResult<TData = Record<string, unknown>> =
  | ToolExecutionSuccess<TData>
  | ToolExecutionFailure;

export function isRegisteredToolName(name: string): name is RegisteredToolName {
  return (REGISTERED_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * Validates a tool name and argument object strictly with Zod.
 */
export function validateToolCallArguments(
  name: string,
  rawArgs: unknown,
):
  | { ok: true; tool: RegisteredToolName; args: ToolArgsMap[RegisteredToolName] }
  | { ok: false; error: ToolExecutionFailure } {
  if (!isRegisteredToolName(name)) {
    return {
      ok: false,
      error: {
        success: false,
        tool: name,
        code: 'UNKNOWN_TOOL',
        message: `Tool "${name}" is not registered.`,
      },
    };
  }

  const schema = ToolArgumentSchemas[name];
  const candidate = rawArgs === undefined || rawArgs === null ? {} : rawArgs;
  const parsed = schema.safeParse(candidate);

  if (!parsed.success) {
    return {
      ok: false,
      error: {
        success: false,
        tool: name,
        code: 'INVALID_ARGUMENTS',
        message: `Invalid arguments for "${name}": ${parsed.error.issues
          .map((i) => `${i.path.join('.') || 'args'}: ${i.message}`)
          .join('; ')}`,
      },
    };
  }

  return {
    ok: true,
    tool: name,
    args: parsed.data as ToolArgsMap[RegisteredToolName],
  };
}
