import { OrbitControls } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useRef, type ComponentRef } from 'react';
import type { SupportedExerciseId } from '../../exercises/exerciseTypes.js';
import { ProceduralHuman3D } from './ProceduralHuman3D.js';

export type ViewerCameraPreset = 'front' | 'side' | 'reset';

export interface Exercise3DCanvasProps {
  exerciseId: SupportedExerciseId;
  playing: boolean;
  loop: boolean;
  speed: number;
  cameraPreset: ViewerCameraPreset;
  presetVersion: number;
  resetSignal: number;
  pausedWhenHidden: boolean;
}

function CameraController({
  preset,
  presetVersion,
}: {
  preset: ViewerCameraPreset;
  presetVersion: number;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);

  useEffect(() => {
    if (preset === 'front') {
      camera.position.set(0, 1.25, 2.75);
    } else if (preset === 'side') {
      camera.position.set(2.75, 1.15, 0.25);
    } else {
      camera.position.set(1.9, 1.3, 2.25);
    }
    camera.lookAt(0, 0.72, 0);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0.72, 0);
      controlsRef.current.update();
    }
  }, [camera, preset, presetVersion]);

  return (
    <OrbitControls
      ref={controlsRef}
      enablePan={false}
      minDistance={1.5}
      maxDistance={4.8}
      maxPolarAngle={Math.PI * 0.52}
    />
  );
}

/**
 * Lazy-loaded Three.js / React Three Fiber 3D demonstration stage with bounded DPR (<= 1.5),
 * charcoal studio lighting, floor grid, OrbitControls, and automatic cleanup on unmount.
 */
export function Exercise3DCanvas({
  exerciseId,
  playing,
  loop,
  speed,
  cameraPreset,
  presetVersion,
  resetSignal,
  pausedWhenHidden,
}: Exercise3DCanvasProps) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [1.9, 1.3, 2.25], fov: 44 }}
      className="h-full w-full"
    >
      <color attach="background" args={['#141614']} />
      <ambientLight intensity={0.75} />
      <directionalLight position={[2.5, 4.5, 3]} intensity={1.35} />
      <directionalLight position={[-2.5, 2, -2]} intensity={0.45} color="#C7F950" />

      <gridHelper args={[5, 12, '#343A33', '#232723']} position={[0, 0, 0]} />

      <ProceduralHuman3D
        exerciseId={exerciseId}
        playing={playing}
        loop={loop}
        speed={speed}
        resetSignal={resetSignal}
        pausedWhenHidden={pausedWhenHidden}
      />

      <CameraController preset={cameraPreset} presetVersion={presetVersion} />
    </Canvas>
  );
}

export default Exercise3DCanvas;
