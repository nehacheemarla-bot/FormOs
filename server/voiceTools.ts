import { Type, type FunctionDeclaration } from '@google/genai';
import { TRAINER_MEMORY_CATEGORIES } from '../src/engines/trainerMemoryTypes.js';
import { SUPPORTED_EXERCISE_IDS } from '../src/exercises/exerciseTypes.js';
export {
  isRegisteredToolName,
  REGISTERED_TOOL_NAMES,
  ToolArgumentSchemas,
  validateToolCallArguments,
  type RegisteredToolName,
  type ToolArgsMap,
  type ToolErrorCode,
  type ToolExecutionFailure,
  type ToolExecutionResult,
  type ToolExecutionSuccess,
} from '../src/features/agent/toolSchemas.js';

export const FORMOS_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'start_workout',
    description:
      'Starts a new workout session. Requires explicit user confirmation (user_confirmed=true) and active camera/pose tracking.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        workout_type: {
          type: Type.STRING,
          format: 'enum',
          enum: ['squat', ...SUPPORTED_EXERCISE_IDS],
          description: 'Supported exercise type to start ("squat" or any registered exercise ID).',
        },
        user_confirmed: {
          type: Type.BOOLEAN,
          description: 'True only after the user explicitly confirmed starting the workout.',
        },
      },
      required: ['workout_type', 'user_confirmed'],
    },
  },
  {
    name: 'pause_workout',
    description:
      'Pauses the currently active workout while preserving accumulated repetitions and session metrics.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: {
          type: Type.STRING,
          description: 'Optional short reason for pausing (for example, resting or catching breath).',
        },
      },
    },
  },
  {
    name: 'resume_workout',
    description:
      'Resumes an existing paused workout session without resetting counts. Requires explicit user confirmation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        user_confirmed: {
          type: Type.BOOLEAN,
          description: 'True only after the user explicitly confirmed resuming the workout.',
        },
      },
      required: ['user_confirmed'],
    },
  },
  {
    name: 'end_workout',
    description:
      'Ends the active, paused, or resting workout, generates its summary, and persists the session. Requires explicit user confirmation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        user_confirmed: {
          type: Type.BOOLEAN,
          description: 'True only after the user explicitly confirmed ending the workout.',
        },
      },
      required: ['user_confirmed'],
    },
  },
  {
    name: 'cancel_workout',
    description:
      'Cancels a prepared, active, paused, or resting workout and records its cancelled status cleanly. Requires explicit user confirmation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        user_confirmed: {
          type: Type.BOOLEAN,
          description: 'True only after the user explicitly confirmed cancelling the workout.',
        },
        reason: {
          type: Type.STRING,
          description: 'Optional short reason for cancelling (for example, pain, dizziness, or stopping early).',
        },
      },
      required: ['user_confirmed'],
    },
  },
  {
    name: 'start_rest_timer',
    description:
      'Starts a single authoritative rest timer (5 to 600 seconds) from an active or paused workout without losing progress. If seconds is omitted, uses the confirmed preferred_rest_duration_sec preference or 60s default.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        seconds: {
          type: Type.INTEGER,
          description: 'Optional rest duration in seconds (between 5 and 600); omit to use confirmed preference or default.',
        },
        reason: {
          type: Type.STRING,
          description: 'Optional reason for resting (for example, between sets or recovery).',
        },
      },
    },
  },
  {
    name: 'extend_rest_timer',
    description:
      'Extends the currently active rest timer by additional seconds (between 5 and 300).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        additional_seconds: {
          type: Type.INTEGER,
          description: 'Additional rest seconds to add (between 5 and 300).',
        },
      },
      required: ['additional_seconds'],
    },
  },
  {
    name: 'skip_rest_timer',
    description:
      'Ends or skips the active rest timer early and resumes the workout cleanly for the next set.',
  },
  {
    name: 'get_workout_status',
    description:
      'Returns the actual live workout status, session ID, repetition counts, duration, tracking status, and latest squat metrics.',
  },
  {
    name: 'get_coaching_verification',
    description:
      'Read-only lookup of deterministic before-and-after tempo consistency verification results, sample counts, measurements, outcome, and limitations from the current or persisted sessions.',
  },
  {
    name: 'get_personal_records',
    description: 'Retrieves the user actual stored personal records for a supported metric and optional exercise ID.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        metric: {
          type: Type.STRING,
          format: 'enum',
          enum: ['max_repetitions', 'best_session', 'best_squat_depth', 'longest_hold_sec'],
          description: 'Personal record metric to query.',
        },
        exercise_id: {
          type: Type.STRING,
          format: 'enum',
          enum: [...SUPPORTED_EXERCISE_IDS],
          description: 'Optional exercise ID filter; defaults to active exercise.',
        },
      },
      required: ['metric'],
    },
  },
  {
    name: 'get_workout_history',
    description: 'Retrieves previous completed and saved workout sessions.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: {
          type: Type.INTEGER,
          description: 'Maximum number of recent sessions to retrieve (between 1 and 20).',
        },
      },
      required: ['limit'],
    },
  },
  {
    name: 'save_workout_note',
    description:
      'Saves a non-empty note attached to the current workout or an explicitly specified completed session.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        note: {
          type: Type.STRING,
          description: 'Non-empty workout note text (max 300 characters).',
        },
        session_id: {
          type: Type.STRING,
          description: 'Optional target session ID when attaching a note to a specific session.',
        },
      },
      required: ['note'],
    },
  },
  {
    name: 'get_latest_workout_recommendation',
    description:
      'Retrieves the latest pending adaptive workout target recommendation (or latest recorded summary if none is pending) without changing any state.',
  },
  {
    name: 'explain_workout_recommendation',
    description:
      'Explains why a workout target recommendation was generated using its actual recorded rationale, supporting evidence, confidence, and warnings.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        recommendation_id: {
          type: Type.STRING,
          description:
            'Optional exact recommendation ID to explain; defaults to the latest pending or recorded recommendation.',
        },
      },
    },
  },
  {
    name: 'get_recommendation_analytics',
    description:
      'Retrieves validated deterministic analytics over stored recommendation decisions (totals, approval/dismissal rates, category breakdown, recent history, and observational effectiveness limits).',
  },
  {
    name: 'approve_workout_recommendation',
    description:
      'Approves an existing pending recommendation ID and updates the user workout target repetitions cleanly. Requires explicit user confirmation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        recommendation_id: {
          type: Type.STRING,
          description: 'Exact ID of the existing pending recommendation to approve.',
        },
        user_confirmed: {
          type: Type.BOOLEAN,
          description: 'True only after the user explicitly confirmed approving this recommendation.',
        },
      },
      required: ['recommendation_id', 'user_confirmed'],
    },
  },
  {
    name: 'dismiss_workout_recommendation',
    description:
      'Dismisses an existing pending recommendation ID without changing the workout target. Requires explicit user confirmation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        recommendation_id: {
          type: Type.STRING,
          description: 'Exact ID of the existing pending recommendation to dismiss.',
        },
        user_confirmed: {
          type: Type.BOOLEAN,
          description: 'True only after the user explicitly confirmed dismissing this recommendation.',
        },
      },
      required: ['recommendation_id', 'user_confirmed'],
    },
  },
  {
    name: 'get_trainer_memory',
    description:
      'Read-only retrieval of confirmed trainer preferences and provenance from persistent local browser memory. Supports optional category or intent filtering.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          format: 'enum',
          enum: [...TRAINER_MEMORY_CATEGORIES],
          description: 'Optional preference category filter.',
        },
        intent: {
          type: Type.STRING,
          format: 'enum',
          enum: ['workout_prep', 'coaching', 'performance', 'general'],
          description: 'Optional retrieval context intent.',
        },
      },
    },
  },
  {
    name: 'save_trainer_preference',
    description:
      'Saves or updates an explicit confirmed user training preference (goal, experience, equipment, workout duration, rest duration, coaching style, or coaching frequency). Requires explicit user confirmation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          format: 'enum',
          enum: [...TRAINER_MEMORY_CATEGORIES],
          description: 'Supported preference category to save or update.',
        },
        value: {
          type: Type.STRING,
          description:
            'Validated preference value (for numbers such as rest seconds or workout minutes pass numeric string or integer; for equipment pass comma-separated items from bodyweight, dumbbells, resistance_bands).',
        },
        user_confirmed: {
          type: Type.BOOLEAN,
          description: 'True only after the user explicitly confirmed saving or updating this preference.',
        },
      },
      required: ['category', 'value', 'user_confirmed'],
    },
  },
  {
    name: 'delete_trainer_preference',
    description:
      'Deletes a saved trainer preference category or clears all trainer preferences without affecting workout or recommendation history. Requires explicit user confirmation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          format: 'enum',
          enum: [...TRAINER_MEMORY_CATEGORIES],
          description: 'Specific preference category to delete.',
        },
        clear_all: {
          type: Type.BOOLEAN,
          description: 'Set true only when explicitly clearing all saved trainer preferences.',
        },
        user_confirmed: {
          type: Type.BOOLEAN,
          description: 'True only after the user explicitly confirmed deleting the preference(s).',
        },
      },
      required: ['user_confirmed'],
    },
  },
  {
    name: 'list_available_exercises',
    description:
      'Lists all 10 supported exercises in FORMOS including measurement type, camera placement guidance, tracking availability, and 3D reference status.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'select_exercise',
    description:
      'Selects one of the 10 supported exercises for live workout and 3D trainer demonstration. Requires explicit user confirmation if switching would interrupt an active workout.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        exercise_id: {
          type: Type.STRING,
          format: 'enum',
          enum: [...SUPPORTED_EXERCISE_IDS],
          description: 'Target exercise ID from the FORMOS exercise catalogue.',
        },
        user_confirmed: {
          type: Type.BOOLEAN,
          description: 'True only after user confirms switching while a workout is active, paused, or resting.',
        },
      },
      required: ['exercise_id'],
    },
  },
  {
    name: 'get_exercise_instructions',
    description:
      'Retrieves instructions, coaching tips, target muscles, camera placement, and safety notes for a supported exercise.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        exercise_id: {
          type: Type.STRING,
          format: 'enum',
          enum: [...SUPPORTED_EXERCISE_IDS],
          description: 'Optional exercise ID to inspect (defaults to selected exercise).',
        },
      },
    },
  },
  {
    name: 'update_hold_target',
    description:
      'Updates the timed-hold duration target in seconds (10–300s) for isometric exercises like forearm_plank when no workout is active.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        hold_seconds: {
          type: Type.INTEGER,
          description: 'Target hold duration in seconds (10 to 300).',
        },
      },
      required: ['hold_seconds'],
    },
  },
];
