import type { SupportedExerciseId } from '../../exercises/exerciseTypes.js';

export interface ProceduralPoseAngles {
  rootPos: [number, number, number];
  rootRotX: number;
  rootRotY: number;
  torsoPitchX: number;
  leftShoulderPitch: number;
  leftShoulderRoll: number;
  leftElbowFlex: number;
  rightShoulderPitch: number;
  rightShoulderRoll: number;
  rightElbowFlex: number;
  leftHipPitch: number;
  leftHipRoll: number;
  leftKneeFlex: number;
  leftAnklePitch: number;
  rightHipPitch: number;
  rightHipRoll: number;
  rightKneeFlex: number;
  rightAnklePitch: number;
}

function defaultStandingPose(): ProceduralPoseAngles {
  return {
    rootPos: [0, 0.92, 0],
    rootRotX: 0,
    rootRotY: 0,
    torsoPitchX: 0,
    leftShoulderPitch: 0,
    leftShoulderRoll: 0.08,
    leftElbowFlex: 0.12,
    rightShoulderPitch: 0,
    rightShoulderRoll: -0.08,
    rightElbowFlex: 0.12,
    leftHipPitch: 0,
    leftHipRoll: 0.03,
    leftKneeFlex: 0,
    leftAnklePitch: 0,
    rightHipPitch: 0,
    rightHipRoll: -0.03,
    rightKneeFlex: 0,
    rightAnklePitch: 0,
  };
}

function smoothWave(tSec: number, periodSec = 2.4): number {
  const phase = ((tSec % periodSec) + periodSec) % periodSec;
  return 0.5 - 0.5 * Math.cos((2 * Math.PI * phase) / periodSec);
}

/**
 * Pure deterministic procedural 3D joint keyframes for all ten exercises.
 * Every exercise runs a unique articulated movement pattern; none reuse squat keyframes.
 */
export function sampleProceduralExercisePose(
  exerciseId: SupportedExerciseId,
  elapsedSec: number,
): ProceduralPoseAngles {
  const pose = defaultStandingPose();

  switch (exerciseId) {
    case 'bodyweight_squat': {
      const p = smoothWave(elapsedSec, 2.6);
      pose.rootPos = [0, 0.92 - 0.36 * p, -0.08 * p];
      pose.torsoPitchX = 0.28 * p;
      pose.leftHipPitch = -1.42 * p;
      pose.rightHipPitch = -1.42 * p;
      pose.leftKneeFlex = 1.68 * p;
      pose.rightKneeFlex = 1.68 * p;
      pose.leftAnklePitch = -0.35 * p;
      pose.rightAnklePitch = -0.35 * p;
      pose.leftShoulderPitch = -1.25 * p;
      pose.rightShoulderPitch = -1.25 * p;
      pose.leftElbowFlex = 0.25 * p;
      pose.rightElbowFlex = 0.25 * p;
      return pose;
    }

    case 'push_up': {
      const p = smoothWave(elapsedSec, 2.2);
      // Prone plank alignment facing floor; elbows flex body down & press up
      pose.rootRotX = Math.PI / 2 - 0.18 + 0.12 * p;
      pose.rootPos = [0, 0.42 - 0.2 * p, 0];
      pose.leftShoulderPitch = -1.35 + 0.4 * p;
      pose.rightShoulderPitch = -1.35 + 0.4 * p;
      pose.leftShoulderRoll = 0.28 + 0.2 * p;
      pose.rightShoulderRoll = -0.28 - 0.2 * p;
      pose.leftElbowFlex = 0.15 + 1.45 * p;
      pose.rightElbowFlex = 0.15 + 1.45 * p;
      pose.leftAnklePitch = 0.5;
      pose.rightAnklePitch = 0.5;
      return pose;
    }

    case 'forward_lunge': {
      // Alternate left step (0..2.6s) and right step (2.6..5.2s)
      const cycle = ((elapsedSec % 5.2) + 5.2) % 5.2;
      const isLeft = cycle < 2.6;
      const p = smoothWave(cycle, 2.6);
      pose.rootPos = [0, 0.92 - 0.32 * p, 0.18 * p];
      pose.torsoPitchX = 0.12 * p;
      if (isLeft) {
        pose.leftHipPitch = -1.32 * p;
        pose.leftKneeFlex = 1.45 * p;
        pose.rightHipPitch = 0.48 * p;
        pose.rightKneeFlex = 1.35 * p;
      } else {
        pose.rightHipPitch = -1.32 * p;
        pose.rightKneeFlex = 1.45 * p;
        pose.leftHipPitch = 0.48 * p;
        pose.leftKneeFlex = 1.35 * p;
      }
      pose.leftShoulderPitch = -0.35 * p;
      pose.rightShoulderPitch = -0.35 * p;
      pose.leftElbowFlex = 0.9 * p;
      pose.rightElbowFlex = 0.9 * p;
      return pose;
    }

    case 'forearm_plank': {
      // Reference static hold position with minimal realistic breathing settle
      const breath = 0.012 * Math.sin(elapsedSec * 2.0);
      pose.rootRotX = Math.PI / 2 - 0.12;
      pose.rootPos = [0, 0.32 + breath, 0];
      pose.leftShoulderPitch = -1.48;
      pose.rightShoulderPitch = -1.48;
      pose.leftElbowFlex = 1.55;
      pose.rightElbowFlex = 1.55;
      pose.leftAnklePitch = 0.5;
      pose.rightAnklePitch = 0.5;
      return pose;
    }

    case 'jumping_jack': {
      const p = smoothWave(elapsedSec, 1.3);
      pose.rootPos = [0, 0.92 + 0.09 * Math.sin(Math.PI * p), 0];
      pose.leftShoulderRoll = 0.1 + 2.55 * p;
      pose.rightShoulderRoll = -0.1 - 2.55 * p;
      pose.leftElbowFlex = 0.25 * (1 - p);
      pose.rightElbowFlex = 0.25 * (1 - p);
      pose.leftHipRoll = 0.04 + 0.38 * p;
      pose.rightHipRoll = -0.04 - 0.38 * p;
      pose.leftKneeFlex = 0.18 * Math.sin(Math.PI * p);
      pose.rightKneeFlex = 0.18 * Math.sin(Math.PI * p);
      return pose;
    }

    case 'high_knees': {
      const s = Math.sin(elapsedSec * 5.0);
      const lDrive = Math.max(0, s);
      const rDrive = Math.max(0, -s);
      pose.rootPos = [0, 0.92 + 0.05 * Math.abs(s), 0];
      pose.leftHipPitch = -1.55 * lDrive + 0.15 * rDrive;
      pose.leftKneeFlex = 1.65 * lDrive;
      pose.rightHipPitch = -1.55 * rDrive + 0.15 * lDrive;
      pose.rightKneeFlex = 1.65 * rDrive;
      // Contralateral athletic arm swing
      pose.leftShoulderPitch = -0.95 * rDrive + 0.45 * lDrive;
      pose.rightShoulderPitch = -0.95 * lDrive + 0.45 * rDrive;
      pose.leftElbowFlex = 1.35;
      pose.rightElbowFlex = 1.35;
      return pose;
    }

    case 'mountain_climber': {
      const s = Math.sin(elapsedSec * 4.8);
      const lDrive = Math.max(0, s);
      const rDrive = Math.max(0, -s);
      pose.rootRotX = Math.PI / 2 - 0.22;
      pose.rootPos = [0, 0.44, 0];
      pose.leftShoulderPitch = -1.35;
      pose.rightShoulderPitch = -1.35;
      pose.leftElbowFlex = 0.1;
      pose.rightElbowFlex = 0.1;
      pose.leftHipPitch = -1.48 * lDrive;
      pose.leftKneeFlex = 1.62 * lDrive;
      pose.rightHipPitch = -1.48 * rDrive;
      pose.rightKneeFlex = 1.62 * rDrive;
      return pose;
    }

    case 'crunch': {
      const p = smoothWave(elapsedSec, 2.2);
      // Supine floor pose (+PI/2 puts back onto floor) with knees bent & upper torso curling
      pose.rootRotX = -Math.PI / 2;
      pose.rootPos = [0, 0.14, 0.15];
      pose.torsoPitchX = 0.68 * p;
      pose.leftHipPitch = -1.15;
      pose.rightHipPitch = -1.15;
      pose.leftKneeFlex = 1.75;
      pose.rightKneeFlex = 1.75;
      pose.leftShoulderPitch = -0.95 - 0.35 * p;
      pose.rightShoulderPitch = -0.95 - 0.35 * p;
      pose.leftElbowFlex = 1.4;
      pose.rightElbowFlex = 1.4;
      return pose;
    }

    case 'glute_bridge': {
      const p = smoothWave(elapsedSec, 2.4);
      // Supine floor bent-knee pose elevating pelvis smoothly into bridge
      pose.rootRotX = -Math.PI / 2 + 0.36 * p;
      pose.rootPos = [0, 0.14 + 0.28 * p, 0];
      pose.torsoPitchX = -0.15 * p;
      pose.leftHipPitch = -1.25 + 0.92 * p;
      pose.rightHipPitch = -1.25 + 0.92 * p;
      pose.leftKneeFlex = 1.65 - 0.28 * p;
      pose.rightKneeFlex = 1.65 - 0.28 * p;
      pose.leftShoulderRoll = 0.22;
      pose.rightShoulderRoll = -0.22;
      return pose;
    }

    case 'calf_raise': {
      const p = smoothWave(elapsedSec, 1.8);
      pose.rootPos = [0, 0.92 + 0.11 * p, 0];
      pose.leftAnklePitch = 0.55 * p;
      pose.rightAnklePitch = 0.55 * p;
      pose.leftElbowFlex = 0.18;
      pose.rightElbowFlex = 0.18;
      return pose;
    }
  }
}
