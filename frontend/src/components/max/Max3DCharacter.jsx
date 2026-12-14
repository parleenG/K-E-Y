import React, { useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Float } from '@react-three/drei';

function Glass({ color = '#c9e1ed', opacity = 0.82 }) {
  return (
    <meshPhysicalMaterial
      color={color}
      roughness={0.12}
      metalness={0.03}
      transmission={0.78}
      thickness={0.5}
      ior={1.34}
      clearcoat={1}
      clearcoatRoughness={0.08}
      transparent
      opacity={opacity}
    />
  );
}

function Joint({ position, color }) {
  return (
    <mesh position={position}>
      <sphereGeometry args={[0.105, 20, 20]} />
      <Glass color={color} opacity={0.9} />
    </mesh>
  );
}

function ArticulatedBody({ emotion, state }) {
  const bodyRef = useRef();
  const headRef = useRef();
  const leftArmRef = useRef();
  const rightArmRef = useRef();
  const leftHandRef = useRef();
  const rightHandRef = useRef();

  useFrame(({ clock }) => {
    const time = clock.getElapsedTime();
    if (bodyRef.current) {
      bodyRef.current.position.y = Math.sin(time * 1.8) * 0.035;
      bodyRef.current.rotation.y = Math.sin(time * 0.45) * 0.045;
    }
    if (headRef.current) {
      const tilt = state === 'thinking' ? 0.16 : emotion === 'happy' ? -0.06 : 0;
      headRef.current.rotation.z = tilt + Math.sin(time * 1.4) * 0.025;
      headRef.current.rotation.y = state === 'thinking' ? Math.sin(time * 1.7) * 0.12 : Math.sin(time * 0.7) * 0.035;
      headRef.current.rotation.x = state === 'speaking' || state === 'listening' ? Math.sin(time * 7) * 0.035 : 0;
    }
    const gesturing = state === 'speaking' || state === 'listening' || state === 'greeting' || emotion === 'happy';
    if (leftArmRef.current && rightArmRef.current) {
      leftArmRef.current.rotation.z = gesturing ? 0.28 + Math.sin(time * 3.8) * 0.13 : Math.sin(time) * 0.025;
      rightArmRef.current.rotation.z = gesturing ? -0.28 - Math.sin(time * 3.8 + 0.7) * 0.13 : -Math.sin(time) * 0.025;
      if (state === 'thinking') {
        rightArmRef.current.rotation.z = -0.78;
        rightArmRef.current.rotation.x = 0.28;
      } else {
        rightArmRef.current.rotation.x = 0;
      }
    }
    if (leftHandRef.current) leftHandRef.current.rotation.z = Math.sin(time * 5) * (gesturing ? 0.16 : 0.035);
    if (rightHandRef.current) rightHandRef.current.rotation.z = -Math.sin(time * 5 + 0.5) * (gesturing ? 0.16 : 0.035);
  });

  const glassColor = emotion === 'serious' ? '#d5e0e8' : emotion === 'happy' ? '#b9d9e9' : '#c9e1ed';

  return (
    <group ref={bodyRef}>
      {/* Head, face and neck */}
      <group ref={headRef} position={[0, 1.42, 0]}>
        <mesh>
          <sphereGeometry args={[0.32, 40, 40]} />
          <Glass color={glassColor} opacity={0.86} />
        </mesh>
        <mesh position={[0, -0.37, 0]}>
          <capsuleGeometry args={[0.095, 0.18, 8, 16]} />
          <Glass color={glassColor} />
        </mesh>
        {[-1, 1].map((side) => (
          <group key={side} position={[side * 0.115, 0.035, 0.278]}>
            <mesh>
              <sphereGeometry args={[0.052, 20, 20]} />
              <meshBasicMaterial color="#f8fcff" />
            </mesh>
            <mesh position={[0, 0, 0.035]}>
              <sphereGeometry args={[0.026, 16, 16]} />
              <meshBasicMaterial color="#36566b" />
            </mesh>
            <mesh position={[0, 0, 0.055]}>
              <sphereGeometry args={[0.009, 12, 12]} />
              <meshBasicMaterial color="#ffffff" />
            </mesh>
          </group>
        ))}
        <mesh position={[0, -0.12, 0.306]} rotation={[0, 0, Math.PI]}>
          <torusGeometry args={[0.055, 0.008, 8, 24, Math.PI]} />
          <meshBasicMaterial color="#5d8195" />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.323, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <sphereGeometry args={[0.075, 16, 16]} />
            <Glass color="#b5d1df" opacity={0.9} />
          </mesh>
        ))}
      </group>

      {/* Upper body and translucent chest core */}
      <mesh position={[0, 0.66, 0]}>
        <capsuleGeometry args={[0.245, 0.47, 12, 24]} />
        <Glass color={glassColor} opacity={0.84} />
      </mesh>
      <mesh position={[0, 0.69, 0.235]} scale={[0.105, 0.105, 0.035]}>
        <sphereGeometry args={[1, 24, 24]} />
        <meshBasicMaterial color="#d9f2ff" />
      </mesh>
      <mesh position={[0, 0.08, 0]}>
        <capsuleGeometry args={[0.19, 0.18, 8, 20]} />
        <Glass color="#b9d5e3" opacity={0.88} />
      </mesh>

      {/* Shoulder joints, segmented arms, palms and fingers */}
      <group ref={leftArmRef} position={[-0.31, 0.91, 0]}>
        <Joint position={[0, 0, 0]} color={glassColor} />
        <mesh position={[-0.055, -0.22, 0]}>
          <capsuleGeometry args={[0.085, 0.31, 8, 16]} />
          <Glass color={glassColor} />
        </mesh>
        <Joint position={[-0.11, -0.43, 0]} color="#b8d7e6" />
        <mesh position={[-0.14, -0.63, 0]}>
          <capsuleGeometry args={[0.07, 0.29, 8, 16]} />
          <Glass color={glassColor} />
        </mesh>
        <group ref={leftHandRef} position={[-0.14, -0.81, 0]}>
          <mesh>
            <sphereGeometry args={[0.085, 18, 18]} />
            <Glass color="#b8d7e6" />
          </mesh>
          {[-0.052, -0.017, 0.018, 0.053].map((x, index) => (
            <mesh key={x} position={[x, -0.095 - (index === 1 || index === 2 ? 0.015 : 0), 0]}>
              <capsuleGeometry args={[0.014, 0.075, 5, 8]} />
              <Glass color="#d9eaf2" />
            </mesh>
          ))}
          <mesh position={[0.095, -0.005, 0]} rotation={[0, 0, -0.8]}>
            <capsuleGeometry args={[0.014, 0.07, 5, 8]} />
            <Glass color="#d9eaf2" />
          </mesh>
        </group>
      </group>

      <group ref={rightArmRef} position={[0.31, 0.91, 0]}>
        <Joint position={[0, 0, 0]} color={glassColor} />
        <mesh position={[0.055, -0.22, 0]}>
          <capsuleGeometry args={[0.085, 0.31, 8, 16]} />
          <Glass color={glassColor} />
        </mesh>
        <Joint position={[0.11, -0.43, 0]} color="#b8d7e6" />
        <mesh position={[0.14, -0.63, 0]}>
          <capsuleGeometry args={[0.07, 0.29, 8, 16]} />
          <Glass color={glassColor} />
        </mesh>
        <group ref={rightHandRef} position={[0.14, -0.81, 0]}>
          <mesh>
            <sphereGeometry args={[0.085, 18, 18]} />
            <Glass color="#b8d7e6" />
          </mesh>
          {[-0.052, -0.017, 0.018, 0.053].map((x, index) => (
            <mesh key={x} position={[x, -0.095 - (index === 1 || index === 2 ? 0.015 : 0), 0]}>
              <capsuleGeometry args={[0.014, 0.075, 5, 8]} />
              <Glass color="#d9eaf2" />
            </mesh>
          ))}
          <mesh position={[-0.095, -0.005, 0]} rotation={[0, 0, 0.8]}>
            <capsuleGeometry args={[0.014, 0.07, 5, 8]} />
            <Glass color="#d9eaf2" />
          </mesh>
        </group>
      </group>

      {/* Articulated legs, knees and feet */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 0.13, -0.03, 0]}>
          <Joint position={[0, 0, 0]} color="#b8d7e6" />
          <mesh position={[0, -0.27, 0]}>
            <capsuleGeometry args={[0.09, 0.35, 8, 16]} />
            <Glass color={glassColor} />
          </mesh>
          <Joint position={[0, -0.51, 0]} color="#b8d7e6" />
          <mesh position={[0, -0.75, 0]}>
            <capsuleGeometry args={[0.075, 0.34, 8, 16]} />
            <Glass color={glassColor} />
          </mesh>
          <mesh position={[0, -0.98, 0.075]} scale={[1, 0.55, 1.5]}>
            <sphereGeometry args={[0.105, 20, 20]} />
            <Glass color="#b8d7e6" />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export function Max3DCharacter({ emotion = 'idle', state = 'idle', size = 300, quality = 'auto' }) {
  const isLowPower = quality === 'low' || (typeof window !== 'undefined' && window.innerWidth < 600);
  const dprSetting = isLowPower ? 1 : [1, 1.5];

  return (
    <div style={{ width: size, height: size * 1.3 }} className="relative">
      <Canvas
        camera={{ position: [0, 0.22, 4.45], fov: 40 }}
        dpr={dprSetting}
        gl={{ antialias: !isLowPower, alpha: true, powerPreference: 'low-power' }}
      >
        <ambientLight intensity={1.1} />
        <directionalLight position={[4, 5, 5]} intensity={1.6} color="#ffffff" />
        <directionalLight position={[-4, 1, -2]} intensity={0.8} color="#c6e4f2" />
        <pointLight position={[0, 1, 2]} intensity={0.35} color="#e5f5ff" />
        <Float speed={state === 'idle' ? 1.2 : 0.25} rotationIntensity={0.035} floatIntensity={0.075}>
          <ArticulatedBody emotion={emotion} state={state} />
        </Float>
      </Canvas>
    </div>
  );
}
