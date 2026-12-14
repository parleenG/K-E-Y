import React, { useRef, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { MeshTransmissionMaterial, Float } from '@react-three/drei';
import * as THREE from 'three';

function ArticulatedBody({ emotion, state }) {
  const groupRef = useRef();
  const headRef = useRef();
  const leftArmRef = useRef();
  const rightArmRef = useRef();
  const leftHandRef = useRef();
  const rightHandRef = useRef();
  const leftLegRef = useRef();
  const rightLegRef = useRef();

  useFrame((stateObj) => {
    const time = stateObj.clock.getElapsedTime();

    // Breathing motion & idle floating
    if (groupRef.current) {
      groupRef.current.position.y = Math.sin(time * 2) * 0.04;
    }

    // Head expressions / movements
    if (headRef.current) {
      if (state === 'thinking') {
        headRef.current.rotation.z = Math.sin(time * 3) * 0.08 + 0.15;
        headRef.current.rotation.y = Math.cos(time * 2) * 0.15;
      } else if (state === 'speaking') {
        headRef.current.rotation.x = Math.sin(time * 8) * 0.06;
      } else if (emotion === 'happy') {
        headRef.current.rotation.x = 0.1;
      } else {
        headRef.current.rotation.set(0, 0, 0);
      }
    }

    // Arm and hand gestures (greeting, celebrating, explaining)
    if (leftArmRef.current && rightArmRef.current) {
      if (state === 'speaking' || emotion === 'happy') {
        leftArmRef.current.rotation.z = Math.sin(time * 6) * 0.25 + 0.4;
        rightArmRef.current.rotation.z = -Math.sin(time * 6) * 0.25 - 0.4;
        if (leftHandRef.current) leftHandRef.current.rotation.x = Math.sin(time * 10) * 0.2;
        if (rightHandRef.current) rightHandRef.current.rotation.x = -Math.sin(time * 10) * 0.2;
      } else if (state === 'thinking') {
        rightArmRef.current.rotation.z = -0.8;
        rightArmRef.current.rotation.x = 0.5;
      } else {
        leftArmRef.current.rotation.z = 0.2;
        rightArmRef.current.rotation.z = -0.2;
      }
    }
  });

  const getGlassColor = () => {
    switch (emotion) {
      case 'happy': return '#60a5fa';
      case 'serious': return '#9333ea';
      case 'celebrating': return '#34d399';
      default: return '#3b82f6';
    }
  };

  return (
    <group ref={groupRef}>
      {/* Head with Eyes */}
      <group ref={headRef} position={[0, 1.35, 0]}>
        <mesh>
          <sphereGeometry args={[0.38, 32, 32]} />
          <MeshTransmissionMaterial
            backside
            samples={4}
            thickness={0.45}
            roughness={0.1}
            transmission={0.95}
            ior={1.5}
            chromaticAberration={0.05}
            color={getGlassColor()}
          />
        </mesh>
        <mesh position={[0.14, 0.04, 0.33]}>
          <sphereGeometry args={[0.045, 16, 16]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
        <mesh position={[-0.14, 0.04, 0.33]}>
          <sphereGeometry args={[0.045, 16, 16]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      </group>

      {/* Torso & Hips */}
      <mesh position={[0, 0.55, 0]}>
        <capsuleGeometry args={[0.28, 0.5, 16, 32]} />
        <MeshTransmissionMaterial
          backside
          samples={4}
          thickness={0.55}
          roughness={0.15}
          transmission={0.9}
          ior={1.5}
          color={getGlassColor()}
        />
      </mesh>

      {/* Left Shoulder, Arm & Articulated Hand with Fingers */}
      <group ref={leftArmRef} position={[-0.38, 0.78, 0]}>
        <mesh position={[-0.18, -0.25, 0]}>
          <capsuleGeometry args={[0.09, 0.4, 8, 16]} />
          <MeshTransmissionMaterial backside samples={2} thickness={0.35} transmission={0.9} color={getGlassColor()} />
        </mesh>
        {/* Hand & Fingers */}
        <group ref={leftHandRef} position={[-0.18, -0.5, 0]}>
          <mesh position={[0, -0.05, 0]}>
            <sphereGeometry args={[0.07, 12, 12]} />
            <MeshTransmissionMaterial backside samples={2} thickness={0.3} transmission={0.9} color={getGlassColor()} />
          </mesh>
          {/* Fingers */}
          <mesh position={[-0.04, -0.12, 0]}><cylinderGeometry args={[0.015, 0.015, 0.08]} /><meshBasicMaterial color="#ffffff" /></mesh>
          <mesh position={[0, -0.13, 0]}><cylinderGeometry args={[0.015, 0.015, 0.09]} /><meshBasicMaterial color="#ffffff" /></mesh>
          <mesh position={[0.04, -0.12, 0]}><cylinderGeometry args={[0.015, 0.015, 0.08]} /><meshBasicMaterial color="#ffffff" /></mesh>
        </group>
      </group>

      {/* Right Shoulder, Arm & Articulated Hand with Fingers */}
      <group ref={rightArmRef} position={[0.38, 0.78, 0]}>
        <mesh position={[0.18, -0.25, 0]}>
          <capsuleGeometry args={[0.09, 0.4, 8, 16]} />
          <MeshTransmissionMaterial backside samples={2} thickness={0.35} transmission={0.9} color={getGlassColor()} />
        </mesh>
        {/* Hand & Fingers */}
        <group ref={rightHandRef} position={[0.18, -0.5, 0]}>
          <mesh position={[0, -0.05, 0]}>
            <sphereGeometry args={[0.07, 12, 12]} />
            <MeshTransmissionMaterial backside samples={2} thickness={0.3} transmission={0.9} color={getGlassColor()} />
          </mesh>
          {/* Fingers */}
          <mesh position={[-0.04, -0.12, 0]}><cylinderGeometry args={[0.015, 0.015, 0.08]} /><meshBasicMaterial color="#ffffff" /></mesh>
          <mesh position={[0, -0.13, 0]}><cylinderGeometry args={[0.015, 0.015, 0.09]} /><meshBasicMaterial color="#ffffff" /></mesh>
          <mesh position={[0.04, -0.12, 0]}><cylinderGeometry args={[0.015, 0.015, 0.08]} /><meshBasicMaterial color="#ffffff" /></mesh>
        </group>
      </group>

      {/* Legs & Feet */}
      <group ref={leftLegRef} position={[-0.14, -0.2, 0]}>
        <mesh position={[0, -0.25, 0]}>
          <capsuleGeometry args={[0.1, 0.5, 8, 16]} />
          <MeshTransmissionMaterial backside samples={2} thickness={0.35} transmission={0.9} color={getGlassColor()} />
        </mesh>
      </group>
      <group ref={rightLegRef} position={[0.14, -0.2, 0]}>
        <mesh position={[0, -0.25, 0]}>
          <capsuleGeometry args={[0.1, 0.5, 8, 16]} />
          <MeshTransmissionMaterial backside samples={2} thickness={0.35} transmission={0.9} color={getGlassColor()} />
        </mesh>
      </group>
    </group>
  );
}

export function Max3DCharacter({ emotion = 'idle', state = 'idle', size = 300, quality = 'auto' }) {
  // Adaptive quality parameters based on environment/prop
  const isLowPower = quality === 'low' || (typeof window !== 'undefined' && window.innerWidth < 600);
  const sampleCount = isLowPower ? 2 : 4;
  const dprSetting = isLowPower ? 1 : [1, 2];

  return (
    <div style={{ width: size, height: size * 1.3 }} className="relative">
      <Canvas
        camera={{ position: [0, 0.8, 3.5], fov: 50 }}
        dpr={dprSetting}
        gl={{ antialias: !isLowPower, alpha: true, powerPreference: 'high-performance' }}
      >
        <ambientLight intensity={0.8} />
        <directionalLight position={[5, 5, 5]} intensity={1.5} />
        <pointLight position={[-5, -5, -5]} intensity={0.5} />
        <Float speed={state === 'idle' ? 1.5 : 0} rotationIntensity={0.1} floatIntensity={0.2}>
          <ArticulatedBody emotion={emotion} state={state} />
        </Float>
      </Canvas>
    </div>
  );
}
