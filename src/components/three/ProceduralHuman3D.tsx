import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type * as THREE from 'three';
import type { SupportedExerciseId } from '../../exercises/exerciseTypes.js';
import { sampleProceduralExercisePose } from './exercise3DAnimations.js';

export interface ProceduralHuman3DProps {
  exerciseId: SupportedExerciseId;
  playing: boolean;
  loop: boolean;
  speed: number;
  resetSignal: number;
  pausedWhenHidden: boolean;
}

const CHARCOAL_LIMB = '#2B2F2C';
const TORSO_SURFACE = '#343835';
const JOINT_LIME = '#C7F950';
const HEAD_SURFACE = '#E2E6DF';

/**
 * Original procedural articulated 3D human mannequin built with connected Three.js bone hierarchy.
 * Animates via smooth deterministic joint keyframe sampling for all ten supported exercises.
 */
export function ProceduralHuman3D({
  exerciseId,
  playing,
  loop,
  speed,
  resetSignal,
  pausedWhenHidden,
}: ProceduralHuman3DProps) {
  const rootRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const leftShoulderRef = useRef<THREE.Group>(null);
  const rightShoulderRef = useRef<THREE.Group>(null);
  const leftElbowRef = useRef<THREE.Group>(null);
  const rightElbowRef = useRef<THREE.Group>(null);
  const leftHipRef = useRef<THREE.Group>(null);
  const rightHipRef = useRef<THREE.Group>(null);
  const leftKneeRef = useRef<THREE.Group>(null);
  const rightKneeRef = useRef<THREE.Group>(null);
  const leftAnkleRef = useRef<THREE.Group>(null);
  const rightAnkleRef = useRef<THREE.Group>(null);

  const animTimeRef = useRef(0);

  useEffect(() => {
    animTimeRef.current = 0;
  }, [exerciseId, resetSignal]);

  useFrame((_, delta) => {
    if (pausedWhenHidden) return;
    if (playing) {
      const clampedDt = Math.min(0.1, delta);
      animTimeRef.current += clampedDt * speed;
      if (!loop && animTimeRef.current > 3.0) {
        animTimeRef.current = 3.0;
      }
    }

    const p = sampleProceduralExercisePose(exerciseId, animTimeRef.current);

    if (rootRef.current) {
      rootRef.current.position.set(p.rootPos[0], p.rootPos[1], p.rootPos[2]);
      rootRef.current.rotation.set(p.rootRotX, p.rootRotY, 0);
    }
    if (torsoRef.current) torsoRef.current.rotation.set(p.torsoPitchX, 0, 0);
    if (leftShoulderRef.current) {
      leftShoulderRef.current.rotation.set(p.leftShoulderPitch, 0, p.leftShoulderRoll);
    }
    if (rightShoulderRef.current) {
      rightShoulderRef.current.rotation.set(p.rightShoulderPitch, 0, p.rightShoulderRoll);
    }
    if (leftElbowRef.current) leftElbowRef.current.rotation.set(-p.leftElbowFlex, 0, 0);
    if (rightElbowRef.current) rightElbowRef.current.rotation.set(-p.rightElbowFlex, 0, 0);
    if (leftHipRef.current) {
      leftHipRef.current.rotation.set(p.leftHipPitch, 0, p.leftHipRoll);
    }
    if (rightHipRef.current) {
      rightHipRef.current.rotation.set(p.rightHipPitch, 0, p.rightHipRoll);
    }
    if (leftKneeRef.current) leftKneeRef.current.rotation.set(p.leftKneeFlex, 0, 0);
    if (rightKneeRef.current) rightKneeRef.current.rotation.set(p.rightKneeFlex, 0, 0);
    if (leftAnkleRef.current) leftAnkleRef.current.rotation.set(p.leftAnklePitch, 0, 0);
    if (rightAnkleRef.current) rightAnkleRef.current.rotation.set(p.rightAnklePitch, 0, 0);
  });

  return (
    <group ref={rootRef} position={[0, 0.92, 0]}>
      {/* Pelvis core */}
      <mesh castShadow>
        <boxGeometry args={[0.3, 0.14, 0.18]} />
        <meshStandardMaterial color={TORSO_SURFACE} roughness={0.5} metalness={0.2} />
      </mesh>

      {/* Upper Spine / Torso / Shoulders / Head */}
      <group ref={torsoRef} position={[0, 0.07, 0]}>
        <mesh position={[0, 0.24, 0]} castShadow>
          <boxGeometry args={[0.34, 0.44, 0.19]} />
          <meshStandardMaterial color={TORSO_SURFACE} roughness={0.45} metalness={0.25} />
        </mesh>

        {/* Neck + Head */}
        <mesh position={[0, 0.51, 0]}>
          <cylinderGeometry args={[0.045, 0.05, 0.09, 12]} />
          <meshStandardMaterial color={CHARCOAL_LIMB} roughness={0.6} />
        </mesh>
        <mesh position={[0, 0.63, 0.01]} castShadow>
          <sphereGeometry args={[0.115, 20, 20]} />
          <meshStandardMaterial color={HEAD_SURFACE} roughness={0.4} metalness={0.1} />
        </mesh>

        {/* Left Shoulder -> Upper Arm -> Elbow -> Forearm */}
        <group ref={leftShoulderRef} position={[0.21, 0.41, 0]}>
          <mesh>
            <sphereGeometry args={[0.052, 12, 12]} />
            <meshStandardMaterial color={JOINT_LIME} emissive={JOINT_LIME} emissiveIntensity={0.28} />
          </mesh>
          <mesh position={[0, -0.14, 0]} castShadow>
            <capsuleGeometry args={[0.04, 0.22, 6, 12]} />
            <meshStandardMaterial color={CHARCOAL_LIMB} roughness={0.5} />
          </mesh>
          <group ref={leftElbowRef} position={[0, -0.28, 0]}>
            <mesh>
              <sphereGeometry args={[0.042, 12, 12]} />
              <meshStandardMaterial color={JOINT_LIME} emissive={JOINT_LIME} emissiveIntensity={0.24} />
            </mesh>
            <mesh position={[0, -0.13, 0]} castShadow>
              <capsuleGeometry args={[0.034, 0.2, 6, 12]} />
              <meshStandardMaterial color={CHARCOAL_LIMB} roughness={0.5} />
            </mesh>
          </group>
        </group>

        {/* Right Shoulder -> Upper Arm -> Elbow -> Forearm */}
        <group ref={rightShoulderRef} position={[-0.21, 0.41, 0]}>
          <mesh>
            <sphereGeometry args={[0.052, 12, 12]} />
            <meshStandardMaterial color={JOINT_LIME} emissive={JOINT_LIME} emissiveIntensity={0.28} />
          </mesh>
          <mesh position={[0, -0.14, 0]} castShadow>
            <capsuleGeometry args={[0.04, 0.22, 6, 12]} />
            <meshStandardMaterial color={CHARCOAL_LIMB} roughness={0.5} />
          </mesh>
          <group ref={rightElbowRef} position={[0, -0.28, 0]}>
            <mesh>
              <sphereGeometry args={[0.042, 12, 12]} />
              <meshStandardMaterial color={JOINT_LIME} emissive={JOINT_LIME} emissiveIntensity={0.24} />
            </mesh>
            <mesh position={[0, -0.13, 0]} castShadow>
              <capsuleGeometry args={[0.034, 0.2, 6, 12]} />
              <meshStandardMaterial color={CHARCOAL_LIMB} roughness={0.5} />
            </mesh>
          </group>
        </group>
      </group>

      {/* Left Hip -> Thigh -> Knee -> Shin -> Ankle/Foot */}
      <group ref={leftHipRef} position={[0.1, -0.05, 0]}>
        <mesh>
          <sphereGeometry args={[0.055, 12, 12]} />
          <meshStandardMaterial color={JOINT_LIME} emissive={JOINT_LIME} emissiveIntensity={0.28} />
        </mesh>
        <mesh position={[0, -0.21, 0]} castShadow>
          <capsuleGeometry args={[0.055, 0.34, 6, 12]} />
          <meshStandardMaterial color={CHARCOAL_LIMB} roughness={0.5} />
        </mesh>
        <group ref={leftKneeRef} position={[0, -0.43, 0]}>
          <mesh>
            <sphereGeometry args={[0.048, 12, 12]} />
            <meshStandardMaterial color={JOINT_LIME} emissive={JOINT_LIME} emissiveIntensity={0.26} />
          </mesh>
          <mesh position={[0, -0.21, 0]} castShadow>
            <capsuleGeometry args={[0.044, 0.34, 6, 12]} />
            <meshStandardMaterial color={CHARCOAL_LIMB} roughness={0.5} />
          </mesh>
          <group ref={leftAnkleRef} position={[0, -0.42, 0]}>
            <mesh position={[0, -0.025, 0.05]} castShadow>
              <boxGeometry args={[0.08, 0.05, 0.18]} />
              <meshStandardMaterial color={HEAD_SURFACE} roughness={0.5} />
            </mesh>
          </group>
        </group>
      </group>

      {/* Right Hip -> Thigh -> Knee -> Shin -> Ankle/Foot */}
      <group ref={rightHipRef} position={[-0.1, -0.05, 0]}>
        <mesh>
          <sphereGeometry args={[0.055, 12, 12]} />
          <meshStandardMaterial color={JOINT_LIME} emissive={JOINT_LIME} emissiveIntensity={0.28} />
        </mesh>
        <mesh position={[0, -0.21, 0]} castShadow>
          <capsuleGeometry args={[0.055, 0.34, 6, 12]} />
          <meshStandardMaterial color={CHARCOAL_LIMB} roughness={0.5} />
        </mesh>
        <group ref={rightKneeRef} position={[0, -0.43, 0]}>
          <mesh>
            <sphereGeometry args={[0.048, 12, 12]} />
            <meshStandardMaterial color={JOINT_LIME} emissive={JOINT_LIME} emissiveIntensity={0.26} />
          </mesh>
          <mesh position={[0, -0.21, 0]} castShadow>
            <capsuleGeometry args={[0.044, 0.34, 6, 12]} />
            <meshStandardMaterial color={CHARCOAL_LIMB} roughness={0.5} />
          </mesh>
          <group ref={rightAnkleRef} position={[0, -0.42, 0]}>
            <mesh position={[0, -0.025, 0.05]} castShadow>
              <boxGeometry args={[0.08, 0.05, 0.18]} />
              <meshStandardMaterial color={HEAD_SURFACE} roughness={0.5} />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
}
