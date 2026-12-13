import { tryGetExerciseDefinition } from '../src/exercises/exerciseRegistry.js';
import type { SupportedExerciseId } from '../src/exercises/exerciseTypes.js';
import {
  BoundedSummaryRepository,
  type NormalizedSessionCollection,
  type NormalizedWorkoutSession,
} from './trainingProfileRepository.js';
import {
  DEFAULT_RECENT_WINDOW_SIZE,
  MAX_ANALYSIS_SESSIONS,
  TrainingProfileSchema,
  type ConsistencyStatus,
  type DataCompleteness,
  type FormQualityTrend,
  type MetricTrend,
  type PersonalRecordMilestone,
  type PersonalRecordProgression,
  type ProfileDepthClass,
  type ProfileFormIssueCode,
  type TrainingFrequency,
  type TrainingInsight,
  type TrainingNoteEntry,
  type TrainingProfile,
  type TrendDirection,
} from './trainingProfileTypes.js';

const DEPTH_RANK: Record<ProfileDepthClass, number> = {
  Shallow: 1,
  Moderate: 2,
  Deep: 3,
};

const RANK_TO_DEPTH: Record<number, ProfileDepthClass> = {
  1: 'Shallow',
  2: 'Moderate',
  3: 'Deep',
};

const DAY_MS = 86_400_000;
const MIN_SESSIONS_FOR_TREND = 3;

function roundTo(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function mean(values: readonly number[]): number {
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function splitBaselineAndRecent<T>(
  items: readonly T[],
  recentWindowSize: number,
): { baseline: readonly T[]; recent: readonly T[] } {
  const recentCount = Math.min(recentWindowSize, Math.ceil(items.length / 2));
  const splitIdx = items.length - recentCount;
  return {
    baseline: items.slice(0, splitIdx),
    recent: items.slice(splitIdx),
  };
}

function computeDepthClassAverage(
  sessions: readonly NormalizedWorkoutSession[],
): ProfileDepthClass | null {
  const ranks = sessions
    .map((s) => (s.averageDepth ? DEPTH_RANK[s.averageDepth] : null))
    .filter((r): r is number => r !== null);
  if (ranks.length === 0) {
    return null;
  }
  const rounded = Math.min(3, Math.max(1, Math.round(mean(ranks))));
  return RANK_TO_DEPTH[rounded] ?? null;
}

function computeAverageTempoNotation(
  sessions: readonly NormalizedWorkoutSession[],
): string | null {
  const valid = sessions
    .map((s) => s.averageTempoNotation)
    .filter((n): n is string => typeof n === 'string' && /^\d+-\d+-\d+$/.test(n));
  if (valid.length === 0) {
    return null;
  }
  let sumD = 0;
  let sumP = 0;
  let sumA = 0;
  for (const notation of valid) {
    const [d, p, a] = notation.split('-').map(Number);
    sumD += d;
    sumP += p;
    sumA += a;
  }
  return `${Math.round(sumD / valid.length)}-${Math.round(sumP / valid.length)}-${Math.round(sumA / valid.length)}`;
}

function computeFrequency(
  sessions: readonly NormalizedWorkoutSession[],
  referenceNowMs: number,
): TrainingFrequency {
  if (sessions.length === 0) {
    return {
      workoutsLast7Days: 0,
      workoutsLast14Days: 0,
      workoutsPerWeekAvg: null,
      averageDaysBetweenWorkouts: null,
      daysSinceLastWorkout: null,
      consistencyStatus: 'insufficient_data',
      consistencyReason: 'No completed workouts recorded yet.',
    };
  }

  const last7Ms = referenceNowMs - 7 * DAY_MS;
  const last14Ms = referenceNowMs - 14 * DAY_MS;
  const workoutsLast7Days = sessions.filter((s) => s.timestampMs >= last7Ms).length;
  const workoutsLast14Days = sessions.filter((s) => s.timestampMs >= last14Ms).length;

  const latestMs = sessions[sessions.length - 1].timestampMs;
  const daysSinceLastWorkout = roundTo(Math.max(0, (referenceNowMs - latestMs) / DAY_MS), 1);

  if (sessions.length === 1) {
    return {
      workoutsLast7Days,
      workoutsLast14Days,
      workoutsPerWeekAvg: null,
      averageDaysBetweenWorkouts: null,
      daysSinceLastWorkout,
      consistencyStatus: 'insufficient_data',
      consistencyReason: 'Only one workout has been recorded; at least 3 sessions are required to evaluate frequency consistency.',
    };
  }

  const gapsDays: number[] = [];
  for (let i = 1; i < sessions.length; i += 1) {
    gapsDays.push(Math.max(0, (sessions[i].timestampMs - sessions[i - 1].timestampMs) / DAY_MS));
  }
  const avgGap = mean(gapsDays);
  const variance = mean(gapsDays.map((g) => (g - avgGap) ** 2));
  const stdGap = Math.sqrt(variance);
  const gapCv = avgGap > 0 ? stdGap / avgGap : 0;

  const firstMs = sessions[0].timestampMs;
  const spanWeeks = Math.max(1, (Math.max(latestMs, referenceNowMs) - firstMs) / (7 * DAY_MS));
  const workoutsPerWeekAvg = roundTo(sessions.length / spanWeeks, 2);
  const averageDaysBetweenWorkouts = roundTo(avgGap, 1);

  if (sessions.length < MIN_SESSIONS_FOR_TREND) {
    return {
      workoutsLast7Days,
      workoutsLast14Days,
      workoutsPerWeekAvg,
      averageDaysBetweenWorkouts,
      daysSinceLastWorkout,
      consistencyStatus: 'insufficient_data',
      consistencyReason: `Recorded ${sessions.length} sessions; at least ${MIN_SESSIONS_FOR_TREND} sessions are required to assess consistency.`,
    };
  }

  let consistencyStatus: ConsistencyStatus;
  let consistencyReason: string;

  if (daysSinceLastWorkout > 21) {
    consistencyStatus = 'inconsistent';
    consistencyReason = `Last workout was ${daysSinceLastWorkout} days ago, indicating a prolonged break.`;
  } else if (workoutsLast14Days >= 3 && avgGap <= 5.5 && gapCv <= 0.45) {
    consistencyStatus = 'consistent';
    consistencyReason = `Consistent cadence with ${workoutsLast14Days} workouts in the last 14 days and an average gap of ${averageDaysBetweenWorkouts} days.`;
  } else if (avgGap <= 10 && gapCv <= 0.75) {
    consistencyStatus = 'moderate';
    consistencyReason = `Moderate cadence averaging ${averageDaysBetweenWorkouts} days between sessions with moderate spacing variation.`;
  } else {
    consistencyStatus = 'inconsistent';
    consistencyReason = `Irregular training intervals averaging ${averageDaysBetweenWorkouts} days apart (spacing variability CV ${roundTo(gapCv, 2)}).`;
  }

  return {
    workoutsLast7Days,
    workoutsLast14Days,
    workoutsPerWeekAvg,
    averageDaysBetweenWorkouts,
    daysSinceLastWorkout,
    consistencyStatus,
    consistencyReason,
  };
}

function getSessionHoldSeconds(session: NormalizedWorkoutSession): number {
  if (session.validHoldDurationMs > 0) {
    return roundTo(session.validHoldDurationMs / 1000, 1);
  }
  return session.durationSec !== null ? roundTo(session.durationSec, 1) : 0;
}

function computePersonalRecordProgression(
  sessions: readonly NormalizedWorkoutSession[],
): PersonalRecordProgression {
  if (sessions.length === 0) {
    return {
      maxRepetitions: { value: null, sessionId: null, achievedAtIso: null },
      bestSquatDepth: { value: null, sessionId: null, achievedAtIso: null },
      bestSession: { value: null, sessionId: null, achievedAtIso: null },
      progression: [],
    };
  }

  const progression: PersonalRecordMilestone[] = [];
  let maxReps = 0;
  let maxRepsSession: NormalizedWorkoutSession | null = null;
  let bestDepthRank = 0;
  let bestDepthSession: NormalizedWorkoutSession | null = null;
  let bestHoldSec = 0;
  let bestHoldSession: NormalizedWorkoutSession | null = null;
  let bestOverallSession: NormalizedWorkoutSession | null = null;

  for (const session of sessions) {
    if (session.measurementType === 'repetitions' && session.validReps > 0 && session.validReps > maxReps) {
      progression.push({
        metric: 'max_repetitions',
        exerciseId: session.exerciseId,
        value: session.validReps,
        previousValue: maxReps > 0 ? maxReps : null,
        sessionId: session.id,
        achievedAtIso: session.timestampIso,
      });
      maxReps = session.validReps;
      maxRepsSession = session;
    }

    if (
      session.exerciseId === 'bodyweight_squat' &&
      session.averageDepth !== null &&
      session.validReps > 0
    ) {
      const rank = DEPTH_RANK[session.averageDepth];
      if (rank > bestDepthRank) {
        progression.push({
          metric: 'best_squat_depth',
          exerciseId: session.exerciseId,
          value: session.averageDepth,
          previousValue: bestDepthRank > 0 ? RANK_TO_DEPTH[bestDepthRank] : null,
          sessionId: session.id,
          achievedAtIso: session.timestampIso,
        });
        bestDepthRank = rank;
        bestDepthSession = session;
      }
    }

    if (session.measurementType === 'timed_hold') {
      const holdSec = getSessionHoldSeconds(session);
      if (holdSec > 0 && holdSec > bestHoldSec) {
        progression.push({
          metric: 'longest_hold_sec',
          exerciseId: session.exerciseId,
          value: holdSec,
          previousValue: bestHoldSec > 0 ? bestHoldSec : null,
          sessionId: session.id,
          achievedAtIso: session.timestampIso,
        });
        bestHoldSec = holdSec;
        bestHoldSession = session;
      }
    }

    if (session.measurementType === 'repetitions' && session.validReps > 0) {
      if (!bestOverallSession) {
        bestOverallSession = session;
      } else if (session.validReps !== bestOverallSession.validReps) {
        if (session.validReps > bestOverallSession.validReps) {
          bestOverallSession = session;
        }
      } else {
        const curDepthRank = session.averageDepth ? DEPTH_RANK[session.averageDepth] : 0;
        const bestCurRank = bestOverallSession.averageDepth
          ? DEPTH_RANK[bestOverallSession.averageDepth]
          : 0;
        if (
          curDepthRank > bestCurRank ||
          (curDepthRank === bestCurRank &&
            (session.durationSec ?? 0) > (bestOverallSession.durationSec ?? 0))
        ) {
          bestOverallSession = session;
        }
      }
    }
  }

  const bestSummarySession = bestOverallSession ?? bestHoldSession;
  const bestSummaryValue = bestOverallSession
    ? bestOverallSession.exerciseId === 'bodyweight_squat'
      ? `${bestOverallSession.validReps} reps (${bestOverallSession.averageDepth ?? 'unavailable'} depth, ${bestOverallSession.durationSec !== null ? `${bestOverallSession.durationSec}s` : 'duration unavailable'})`
      : `${bestOverallSession.validReps} reps (${tryGetExerciseDefinition(bestOverallSession.exerciseId)?.displayName ?? bestOverallSession.exerciseId}, ${bestOverallSession.durationSec !== null ? `${bestOverallSession.durationSec}s` : 'duration unavailable'})`
    : bestHoldSession
      ? `${bestHoldSec}s hold (${tryGetExerciseDefinition(bestHoldSession.exerciseId)?.displayName ?? bestHoldSession.exerciseId})`
      : null;

  return {
    maxRepetitions: {
      value: maxRepsSession ? maxRepsSession.validReps : null,
      sessionId: maxRepsSession?.id ?? null,
      achievedAtIso: maxRepsSession?.timestampIso ?? null,
    },
    bestSquatDepth: {
      value: bestDepthSession?.averageDepth ?? null,
      sessionId: bestDepthSession?.id ?? null,
      achievedAtIso: bestDepthSession?.timestampIso ?? null,
    },
    bestSession: bestSummarySession
      ? {
          value: bestSummaryValue,
          sessionId: bestSummarySession.id,
          achievedAtIso: bestSummarySession.timestampIso,
        }
      : { value: null, sessionId: null, achievedAtIso: null },
    progression,
  };
}

function computeRepetitionTrend(
  sessions: readonly NormalizedWorkoutSession[],
  recentWindowSize: number,
): MetricTrend {
  if (sessions.length < MIN_SESSIONS_FOR_TREND) {
    return {
      direction: 'insufficient_data',
      recentAvg: null,
      baselineAvg: null,
      delta: null,
      deltaPct: null,
      sampleCount: sessions.length,
      reason: `At least ${MIN_SESSIONS_FOR_TREND} completed sessions are needed to measure repetition trends (currently ${sessions.length}).`,
    };
  }

  const { baseline, recent } = splitBaselineAndRecent(sessions, recentWindowSize);
  const baselineAvg = roundTo(mean(baseline.map((s) => s.validReps)), 2);
  const recentAvg = roundTo(mean(recent.map((s) => s.validReps)), 2);
  const delta = roundTo(recentAvg - baselineAvg, 2);
  const deltaPct =
    baselineAvg > 0 ? roundTo(((recentAvg - baselineAvg) / baselineAvg) * 100, 1) : null;

  let direction: TrendDirection = 'stable';
  if (baselineAvg > 0) {
    if ((recentAvg - baselineAvg) / baselineAvg >= 0.1 && Math.abs(delta) >= 1) {
      direction = 'improving';
    } else if ((recentAvg - baselineAvg) / baselineAvg <= -0.1 && Math.abs(delta) >= 1) {
      direction = 'declining';
    }
  } else if (delta >= 1) {
    direction = 'improving';
  }

  const reason =
    direction === 'improving'
      ? `Recent average (${recentAvg} valid reps) increased compared to the earlier baseline (${baselineAvg} valid reps).`
      : direction === 'declining'
        ? `Recent average (${recentAvg} valid reps) decreased compared to the earlier baseline (${baselineAvg} valid reps).`
        : `Recent average (${recentAvg} valid reps) remained stable against the earlier baseline (${baselineAvg} valid reps).`;

  return {
    direction,
    recentAvg,
    baselineAvg,
    delta,
    deltaPct,
    sampleCount: sessions.length,
    reason,
  };
}

function computeDepthTrend(
  sessions: readonly NormalizedWorkoutSession[],
  recentWindowSize: number,
): MetricTrend {
  const withDepth = sessions.filter(
    (s): s is NormalizedWorkoutSession & { averageDepth: ProfileDepthClass } =>
      s.averageDepth !== null,
  );
  if (withDepth.length < MIN_SESSIONS_FOR_TREND) {
    return {
      direction: 'insufficient_data',
      recentAvg: null,
      baselineAvg: null,
      delta: null,
      deltaPct: null,
      sampleCount: withDepth.length,
      reason: `At least ${MIN_SESSIONS_FOR_TREND} sessions with recorded squat depth are needed (currently ${withDepth.length}).`,
    };
  }

  const { baseline, recent } = splitBaselineAndRecent(withDepth, recentWindowSize);
  const baselineAvg = roundTo(mean(baseline.map((s) => DEPTH_RANK[s.averageDepth])), 2);
  const recentAvg = roundTo(mean(recent.map((s) => DEPTH_RANK[s.averageDepth])), 2);
  const delta = roundTo(recentAvg - baselineAvg, 2);
  const deltaPct = roundTo((delta / baselineAvg) * 100, 1);

  let direction: TrendDirection = 'stable';
  if (delta >= 0.25) {
    direction = 'improving';
  } else if (delta <= -0.25) {
    direction = 'declining';
  }

  const reason =
    direction === 'improving'
      ? `Estimated squat depth score improved from ${baselineAvg}/3 to ${recentAvg}/3.`
      : direction === 'declining'
        ? `Estimated squat depth score decreased from ${baselineAvg}/3 to ${recentAvg}/3.`
        : `Estimated squat depth score stayed steady near ${recentAvg}/3.`;

  return {
    direction,
    recentAvg,
    baselineAvg,
    delta,
    deltaPct,
    sampleCount: withDepth.length,
    reason,
  };
}

function computeFormQualityTrend(
  sessions: readonly NormalizedWorkoutSession[],
  recentWindowSize: number,
): FormQualityTrend {
  const issueTotals: Record<ProfileFormIssueCode, number> = {
    excessive_torso_lean: 0,
    knee_alignment_deviation: 0,
    left_right_asymmetry: 0,
    incomplete_depth: 0,
    unstable_tracking: 0,
  };

  const measured = sessions.filter(
    (s) => s.feedbackFrequency !== null && s.totalFormIssues !== null && s.totalRepetitions > 0,
  );

  for (const s of measured) {
    for (const key of Object.keys(issueTotals) as ProfileFormIssueCode[]) {
      issueTotals[key] += s.feedbackFrequency![key] ?? 0;
    }
  }

  let mostFrequentIssue: ProfileFormIssueCode | null = null;
  let maxIssueCount = 0;
  for (const key of Object.keys(issueTotals) as ProfileFormIssueCode[]) {
    if (issueTotals[key] > maxIssueCount) {
      maxIssueCount = issueTotals[key];
      mostFrequentIssue = key;
    }
  }

  if (measured.length < MIN_SESSIONS_FOR_TREND) {
    return {
      direction: 'insufficient_data',
      recentIssueRatePerRep: null,
      baselineIssueRatePerRep: null,
      delta: null,
      sampleCount: measured.length,
      mostFrequentIssue,
      reason: `At least ${MIN_SESSIONS_FOR_TREND} sessions with recorded form measurements are needed (currently ${measured.length}).`,
    };
  }

  const rate = (s: NormalizedWorkoutSession) => (s.totalFormIssues ?? 0) / s.totalRepetitions;
  const { baseline, recent } = splitBaselineAndRecent(measured, recentWindowSize);
  const baselineRate = roundTo(mean(baseline.map(rate)), 2);
  const recentRate = roundTo(mean(recent.map(rate)), 2);
  const delta = roundTo(recentRate - baselineRate, 2);

  // Lower form-issue rate per repetition means higher form quality.
  let direction: TrendDirection = 'stable';
  if (delta <= -0.1) {
    direction = 'improving';
  } else if (delta >= 0.1) {
    direction = 'declining';
  }

  const reason =
    direction === 'improving'
      ? `Recorded form alerts per rep decreased from ${baselineRate} to ${recentRate}.`
      : direction === 'declining'
        ? `Recorded form alerts per rep increased from ${baselineRate} to ${recentRate}.`
        : `Recorded form alerts per rep stayed steady around ${recentRate}.`;

  return {
    direction,
    recentIssueRatePerRep: recentRate,
    baselineIssueRatePerRep: baselineRate,
    delta,
    sampleCount: measured.length,
    mostFrequentIssue,
    reason,
  };
}

function computeDurationTrend(
  sessions: readonly NormalizedWorkoutSession[],
  recentWindowSize: number,
): MetricTrend {
  const withDuration = sessions.filter(
    (s): s is NormalizedWorkoutSession & { durationSec: number } =>
      s.durationSec !== null && s.durationSec > 0,
  );
  if (withDuration.length < MIN_SESSIONS_FOR_TREND) {
    return {
      direction: 'insufficient_data',
      recentAvg: null,
      baselineAvg: null,
      delta: null,
      deltaPct: null,
      sampleCount: withDuration.length,
      reason: `At least ${MIN_SESSIONS_FOR_TREND} sessions with measured durations are needed (currently ${withDuration.length}).`,
    };
  }

  const { baseline, recent } = splitBaselineAndRecent(withDuration, recentWindowSize);
  const baselineAvg = roundTo(mean(baseline.map((s) => s.durationSec)), 1);
  const recentAvg = roundTo(mean(recent.map((s) => s.durationSec)), 1);
  const delta = roundTo(recentAvg - baselineAvg, 1);
  const deltaPct =
    baselineAvg > 0 ? roundTo(((recentAvg - baselineAvg) / baselineAvg) * 100, 1) : null;

  let direction: TrendDirection = 'stable';
  if (baselineAvg > 0 && Math.abs(delta) >= 5) {
    if ((recentAvg - baselineAvg) / baselineAvg >= 0.1) {
      direction = 'improving';
    } else if ((recentAvg - baselineAvg) / baselineAvg <= -0.1) {
      direction = 'declining';
    }
  }

  const reason =
    direction === 'improving'
      ? `Measured session duration increased from ${baselineAvg}s to ${recentAvg}s.`
      : direction === 'declining'
        ? `Measured session duration decreased from ${baselineAvg}s to ${recentAvg}s.`
        : `Measured session duration stayed near ${recentAvg}s.`;

  return {
    direction,
    recentAvg,
    baselineAvg,
    delta,
    deltaPct,
    sampleCount: withDuration.length,
    reason,
  };
}

function buildTrainingInsights(params: {
  sessions: readonly NormalizedWorkoutSession[];
  squatSessionsCount: number;
  frequency: TrainingFrequency;
  pr: PersonalRecordProgression;
  repsTrend: MetricTrend;
  depthTrend: MetricTrend;
  formTrend: FormQualityTrend;
}): TrainingInsight[] {
  const { sessions, squatSessionsCount, frequency, pr, repsTrend, depthTrend, formTrend } = params;
  const insights: TrainingInsight[] = [];

  if (sessions.length === 0) {
    insights.push({
      id: 'insight-empty-history',
      category: 'data_sufficiency',
      sentiment: 'neutral',
      message:
        'There is no completed workout history yet. Complete a workout session to generate performance analysis and trends.',
      supportingData: { completed_sessions: 0 },
      reliable: false,
    });
    return insights;
  }

  if (sessions.length < MIN_SESSIONS_FOR_TREND) {
    insights.push({
      id: 'insight-limited-history',
      category: 'data_sufficiency',
      sentiment: 'neutral',
      message: `Only ${sessions.length} completed workout(s) recorded. There is not enough historical data yet (minimum ${MIN_SESSIONS_FOR_TREND} sessions) to establish a reliable performance trend.`,
      supportingData: {
        completed_sessions: sessions.length,
        minimum_required: MIN_SESSIONS_FOR_TREND,
      },
      reliable: false,
    });
  }

  if (repsTrend.direction === 'improving') {
    insights.push({
      id: 'insight-reps-improving',
      category: 'repetitions',
      sentiment: 'positive',
      message: `Your completed repetition output increased from an average of ${repsTrend.baselineAvg} to ${repsTrend.recentAvg} valid reps across ${repsTrend.sampleCount} recorded sessions.`,
      supportingData: {
        baseline_avg_reps: repsTrend.baselineAvg,
        recent_avg_reps: repsTrend.recentAvg,
        delta_pct: repsTrend.deltaPct,
      },
      reliable: true,
    });
  } else if (repsTrend.direction === 'declining') {
    insights.push({
      id: 'insight-reps-declining',
      category: 'repetitions',
      sentiment: 'attention',
      message: `Your completed repetition output decreased from ${repsTrend.baselineAvg} to ${repsTrend.recentAvg} valid reps in your recent sessions.`,
      supportingData: {
        baseline_avg_reps: repsTrend.baselineAvg,
        recent_avg_reps: repsTrend.recentAvg,
        delta_pct: repsTrend.deltaPct,
      },
      reliable: true,
    });
  }

  if (frequency.consistencyStatus === 'consistent') {
    insights.push({
      id: 'insight-frequency-consistent',
      category: 'consistency',
      sentiment: 'positive',
      message: `Your workout frequency has been consistent over the last two weeks (${frequency.workoutsLast14Days} sessions, averaging ${frequency.averageDaysBetweenWorkouts} days apart).`,
      supportingData: {
        workouts_last_14_days: frequency.workoutsLast14Days,
        avg_days_between: frequency.averageDaysBetweenWorkouts,
      },
      reliable: true,
    });
  } else if (frequency.consistencyStatus === 'inconsistent') {
    insights.push({
      id: 'insight-frequency-inconsistent',
      category: 'consistency',
      sentiment: 'attention',
      message: `Your workout schedule has had irregular gaps (averaging ${frequency.averageDaysBetweenWorkouts} days between workouts; last workout ${frequency.daysSinceLastWorkout} days ago).`,
      supportingData: {
        workouts_last_14_days: frequency.workoutsLast14Days,
        avg_days_between: frequency.averageDaysBetweenWorkouts,
        days_since_last: frequency.daysSinceLastWorkout,
      },
      reliable: true,
    });
  }

  if (depthTrend.direction === 'improving') {
    insights.push({
      id: 'insight-depth-improving',
      category: 'depth',
      sentiment: 'positive',
      message: `Your average estimated squat depth has improved across recent measured sessions (${depthTrend.baselineAvg}/3 to ${depthTrend.recentAvg}/3 depth index).`,
      supportingData: {
        baseline_depth_index: depthTrend.baselineAvg,
        recent_depth_index: depthTrend.recentAvg,
        measured_sessions: depthTrend.sampleCount,
      },
      reliable: true,
    });
  } else if (
    depthTrend.direction === 'insufficient_data' &&
    squatSessionsCount >= MIN_SESSIONS_FOR_TREND
  ) {
    insights.push({
      id: 'insight-depth-unavailable',
      category: 'data_sufficiency',
      sentiment: 'neutral',
      message: `Squat depth measurements are available for only ${depthTrend.sampleCount} session(s), so depth trend analysis remains unavailable.`,
      supportingData: { measured_depth_sessions: depthTrend.sampleCount },
      reliable: false,
    });
  }

  if (formTrend.direction === 'declining') {
    insights.push({
      id: 'insight-form-issues-up',
      category: 'form_quality',
      sentiment: 'attention',
      message: `Recorded form feedback alerts per repetition increased from ${formTrend.baselineIssueRatePerRep} to ${formTrend.recentIssueRatePerRep}${formTrend.mostFrequentIssue ? ` (most frequent: ${formTrend.mostFrequentIssue})` : ''}.`,
      supportingData: {
        baseline_issue_rate: formTrend.baselineIssueRatePerRep,
        recent_issue_rate: formTrend.recentIssueRatePerRep,
        most_frequent_issue: formTrend.mostFrequentIssue,
      },
      reliable: true,
    });
  } else if (formTrend.direction === 'improving') {
    insights.push({
      id: 'insight-form-improving',
      category: 'form_quality',
      sentiment: 'positive',
      message: `Recorded form alerts per repetition improved from ${formTrend.baselineIssueRatePerRep} to ${formTrend.recentIssueRatePerRep}.`,
      supportingData: {
        baseline_issue_rate: formTrend.baselineIssueRatePerRep,
        recent_issue_rate: formTrend.recentIssueRatePerRep,
      },
      reliable: true,
    });
  }

  if (pr.maxRepetitions.value !== null && pr.progression.length > 0) {
    const latestMilestone = pr.progression[pr.progression.length - 1];
    insights.push({
      id: 'insight-pr-summary',
      category: 'personal_record',
      sentiment: 'positive',
      message: `Current squat repetition personal best is ${pr.maxRepetitions.value} valid reps across ${pr.progression.length} recorded personal record milestone(s) (${latestMilestone.metric}: ${latestMilestone.value}).`,
      supportingData: {
        max_repetitions_pr: pr.maxRepetitions.value,
        milestone_count: pr.progression.length,
      },
      reliable: true,
    });
  }

  return insights;
}

export interface AnalyzeProfileOptions {
  recentWindowSize?: number;
  maxSessions?: number;
}

/**
 * Pure deterministic Training Profile and Performance Analysis engine.
 * Accepts either normalized collection or raw records (wrapped in BoundedSummaryRepository).
 */
export function analyzeTrainingProfile(
  rawOrNormalized: readonly unknown[] | NormalizedSessionCollection,
  nowIso: string = new Date().toISOString(),
  options: AnalyzeProfileOptions = {},
): TrainingProfile {
  const recentWindowSize = Math.max(
    2,
    Math.min(20, Math.floor(options.recentWindowSize ?? DEFAULT_RECENT_WINDOW_SIZE)),
  );
  const parsedNow = Date.parse(nowIso);
  const safeNowMs = Number.isNaN(parsedNow) ? Date.now() : parsedNow;
  const generatedAtIso = new Date(safeNowMs).toISOString();

  const collection: NormalizedSessionCollection = Array.isArray(rawOrNormalized)
    ? new BoundedSummaryRepository(rawOrNormalized).getNormalizedSessions(options.maxSessions)
    : (rawOrNormalized as NormalizedSessionCollection);

  const sessions = collection.sessions;
  const repetitionSessions = sessions.filter((s) => s.measurementType === 'repetitions');
  const timedHoldSessions = sessions.filter((s) => s.measurementType === 'timed_hold');
  const squatSessions = sessions.filter((s) => s.exerciseId === 'bodyweight_squat');

  const totalCompletedWorkouts = sessions.length;
  const totalValidRepetitions = repetitionSessions.reduce((acc, s) => acc + s.validReps, 0);
  const totalIncompleteRepetitions = repetitionSessions.reduce(
    (acc, s) => acc + s.incompleteReps,
    0,
  );
  const totalRepetitions = totalValidRepetitions + totalIncompleteRepetitions;
  const totalValidHoldSec = roundTo(
    timedHoldSessions.reduce((acc, s) => acc + getSessionHoldSeconds(s), 0),
    1,
  );

  const durationValues = sessions
    .map((s) => s.durationSec)
    .filter((d): d is number => d !== null && d > 0);
  const totalDurationSec =
    durationValues.length > 0 ? roundTo(durationValues.reduce((a, b) => a + b, 0), 1) : null;
  const averageWorkoutDurationSec =
    durationValues.length > 0 ? roundTo(mean(durationValues), 1) : null;

  const dataCompleteness: DataCompleteness =
    sessions.length === 0
      ? 'empty'
      : sessions.length < MIN_SESSIONS_FOR_TREND
        ? 'limited'
        : 'sufficient';

  const frequency = computeFrequency(sessions, safeNowMs);
  const pr = computePersonalRecordProgression(sessions);
  const repsTrend = computeRepetitionTrend(repetitionSessions, recentWindowSize);
  const depthTrend = computeDepthTrend(squatSessions, recentWindowSize);
  const formQualityTrend = computeFormQualityTrend(repetitionSessions, recentWindowSize);
  const durationTrend = computeDurationTrend(sessions, recentWindowSize);

  const recentSlice = sessions.slice(-recentWindowSize);
  const recentRepSlice = recentSlice.filter((s) => s.measurementType === 'repetitions');
  const recentSquatSlice = recentSlice.filter((s) => s.exerciseId === 'bodyweight_squat');
  const recentDurations = recentSlice
    .map((s) => s.durationSec)
    .filter((d): d is number => d !== null && d > 0);
  const recentTotalReps = recentRepSlice.reduce((acc, s) => acc + s.totalRepetitions, 0);
  const recentValidReps = recentRepSlice.reduce((acc, s) => acc + s.validReps, 0);

  const recentPerformance = {
    windowSize: recentWindowSize,
    sessionCount: recentSlice.length,
    averageValidReps:
      recentRepSlice.length > 0 ? roundTo(mean(recentRepSlice.map((s) => s.validReps)), 2) : null,
    averageDurationSec: recentDurations.length > 0 ? roundTo(mean(recentDurations), 1) : null,
    averageDepth: computeDepthClassAverage(recentSquatSlice),
    averageTempoNotation: computeAverageTempoNotation(recentRepSlice),
    completionRate:
      recentTotalReps > 0 ? roundTo(recentValidReps / recentTotalReps, 3) : null,
  };

  const groupedByExercise = new Map<SupportedExerciseId, NormalizedWorkoutSession[]>();
  for (const s of sessions) {
    const existing = groupedByExercise.get(s.exerciseId) ?? [];
    existing.push(s);
    groupedByExercise.set(s.exerciseId, existing);
  }

  const exercises = Array.from(groupedByExercise.entries()).map(([exerciseId, group]) => {
    const isTimedHold = group[0].measurementType === 'timed_hold';
    const def = tryGetExerciseDefinition(exerciseId);
    const groupValidRepSessions = group.filter((s) => s.validReps > 0);
    const groupTotalReps = group.reduce((acc, s) => acc + s.validReps, 0);
    const holdValues = group.map((s) => getSessionHoldSeconds(s)).filter((sec) => sec > 0);
    const totalHold = holdValues.length > 0 ? roundTo(holdValues.reduce((a, b) => a + b, 0), 1) : 0;
    const bestHold = holdValues.length > 0 ? Math.max(...holdValues) : null;

    return {
      workoutType: group[0].workoutType,
      exerciseId,
      displayName: def?.displayName ?? exerciseId,
      measurementType: group[0].measurementType,
      sessionsCount: group.length,
      totalValidReps: isTimedHold ? 0 : groupTotalReps,
      averageValidReps: isTimedHold ? null : roundTo(mean(group.map((s) => s.validReps)), 2),
      bestValidReps:
        !isTimedHold && groupValidRepSessions.length > 0
          ? Math.max(...groupValidRepSessions.map((s) => s.validReps))
          : null,
      totalValidHoldSec: isTimedHold ? totalHold : 0,
      bestHoldSec: isTimedHold ? bestHold : null,
      averageDepth: exerciseId === 'bodyweight_squat' ? computeDepthClassAverage(group) : null,
      latestSessionAtIso: group[group.length - 1].timestampIso,
    };
  });

  const recentHistoryNewestFirst = [...sessions]
    .reverse()
    .slice(0, 10)
    .map((s) => ({
      id: s.id,
      timestampIso: s.timestampIso,
      workoutType: s.workoutType,
      exerciseId: s.exerciseId,
      measurementType: s.measurementType,
      validReps: s.validReps,
      incompleteReps: s.incompleteReps,
      totalRepetitions: s.totalRepetitions,
      validHoldDurationMs: s.validHoldDurationMs,
      durationSec: s.durationSec,
      averageDepth: s.exerciseId === 'bodyweight_squat' ? s.averageDepth : null,
      averageTempoNotation: s.averageTempoNotation,
      formIssuesCount: s.totalFormIssues,
    }));

  const noteItems: TrainingNoteEntry[] = [];
  for (const s of [...sessions].reverse()) {
    for (const note of s.notes) {
      noteItems.push({
        sessionId: s.id,
        timestampIso: s.timestampIso,
        workoutType: s.workoutType,
        exerciseId: s.exerciseId,
        note,
      });
    }
  }

  const insights = buildTrainingInsights({
    sessions,
    squatSessionsCount: squatSessions.length,
    frequency,
    pr,
    repsTrend,
    depthTrend,
    formTrend: formQualityTrend,
  });

  const profile: TrainingProfile = {
    generatedAtIso,
    maxSessionsAnalyzed: MAX_ANALYSIS_SESSIONS,
    analyzedSessionCount: totalCompletedWorkouts,
    droppedCorruptedCount: collection.droppedCount,
    dataCompleteness,
    overview: {
      totalCompletedWorkouts,
      totalIncompleteWorkouts: collection.incompleteCount ?? 0,
      totalCancelledWorkouts: collection.cancelledCount ?? 0,
      totalValidRepetitions,
      totalIncompleteRepetitions,
      totalRepetitions,
      totalValidHoldSec,
      timedHoldSessionsCount: timedHoldSessions.length,
      repetitionSessionsCount: repetitionSessions.length,
      totalDurationSec,
      averageWorkoutDurationSec,
      measuredDurationSessions: durationValues.length,
      firstWorkoutAtIso: sessions.length > 0 ? sessions[0].timestampIso : null,
      latestWorkoutAtIso: sessions.length > 0 ? sessions[sessions.length - 1].timestampIso : null,
    },
    frequency,
    exerciseHistory: {
      exercises,
      recentSessions: recentHistoryNewestFirst,
    },
    personalRecordProgression: pr,
    performanceTrends: {
      repetitionsTrend: repsTrend,
      depthTrend,
      formQualityTrend,
      durationTrend,
    },
    recentPerformance,
    trainingNotes: {
      totalNotes: noteItems.length,
      items: noteItems,
    },
    insights,
  };

  return TrainingProfileSchema.parse(profile);
}
