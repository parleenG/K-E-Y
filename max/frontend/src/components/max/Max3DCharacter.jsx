import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Float, MeshTransmissionMaterial } from '@react-three/drei';
import * as THREE from 'three';

const EMOTION_TINTS = {
  idle: '#bceef4',
  happy: '#b9f3f1',
  curious: '#c7e8ff',
  focused: '#c5d8f2',
  celebrating: '#f5d6f1',
  concerned: '#d9dafa',
  empathetic: '#d9dafa',
  surprised: '#d4f0ff'
};

function Joint({ position, scale = 1 }) {
  return (
    <group position={position} scale={scale}>
      <mesh>
        <sphereGeometry args={[0.105, 20, 16]} />
        <meshPhysicalMaterial color="#9cbac5" metalness={0.78} roughness={0.22} />
      </mesh>
      <mesh position={[0, 0, 0.075]}>
        <sphereGeometry args={[0.052, 16, 12]} />
        <meshStandardMaterial color="#dffaff" metalness={0.55} roughness={0.16} emissive="#5bc8df" emissiveIntensity={0.16} />
      </mesh>
    </group>
  );
}

function Eye({ position, emotion, state, reducedMotion }) {
  const eye = useRef();
  const pupil = useRef();

  useFrame(({ clock }, delta) => {
    if (!eye.current || !pupil.current) return;
    const time = clock.getElapsedTime();
    const phase = time % 4.9;
    const primaryBlink = Math.max(0, 1 - Math.abs(phase - 0.13) / 0.13);
    const doublePhase = (time + 0.32) % 13.7;
    const doubleBlink = Math.max(0, 1 - Math.abs(doublePhase - 0.13) / 0.13);
    const blink = reducedMotion ? 0 : Math.max(primaryBlink, doubleBlink * 0.85);
    eye.current.scale.y = THREE.MathUtils.damp(eye.current.scale.y, 1 - blink * 0.9, 22, delta);
    const curious = emotion === 'curious' || state === 'listening';
    const targetX = curious ? 0.025 : state === 'thinking' ? Math.sin(time * 0.8) * 0.018 : Math.sin(time * 0.32) * 0.008;
    const targetY = state === 'thinking' ? 0.012 : 0;
    pupil.current.position.x = THREE.MathUtils.damp(pupil.current.position.x, targetX, 5, delta);
    pupil.current.position.y = THREE.MathUtils.damp(pupil.current.position.y, targetY, 5, delta);
  });

  return (
    <group ref={eye} position={position}>
      <mesh>
        <sphereGeometry args={[0.085, 20, 16]} />
        <meshStandardMaterial color="#102a43" roughness={0.2} />
      </mesh>
      <group ref={pupil} position={[-0.024, 0.032, 0.064]}>
        <mesh>
          <sphereGeometry args={[0.022, 12, 10]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      </group>
    </group>
  );
}

function Face({ emotion, state, reducedMotion }) {
  const mouth = useMemo(() => {
    const concern = emotion === 'concerned' || emotion === 'empathetic';
    const happy = emotion === 'happy' || emotion === 'celebrating';
    const y = concern ? -0.12 : happy ? -0.155 : -0.13;
    const control = concern ? -0.075 : happy ? -0.105 : -0.13;
    return new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.075, control, 0.365),
        new THREE.Vector3(-0.035, y, 0.378),
        new THREE.Vector3(0.035, y, 0.378),
        new THREE.Vector3(0.075, control, 0.365)
      ]),
      12, 0.011, 6, false
    );
  }, [emotion]);

  useEffect(() => () => mouth.dispose(), [mouth]);
  const mouthOpen = useRef(null);
  const isSpeaking = state === 'speaking' || state === 'explaining';

  useFrame(({ clock }, delta) => {
    if (!mouthOpen.current) return;
    const pulse = isSpeaking && !reducedMotion
      ? 0.004 + (0.5 + 0.5 * Math.sin(clock.elapsedTime * 11.5)) * 0.026
      : 0.004;
    mouthOpen.current.scale.y = THREE.MathUtils.damp(mouthOpen.current.scale.y, pulse, 18, delta);
  });

  return (
    <group>
      <Eye position={[-0.17, 0.055, 0.34]} emotion={emotion} state={state} reducedMotion={reducedMotion} />
      <Eye position={[0.17, 0.055, 0.34]} emotion={emotion} state={state} reducedMotion={reducedMotion} />
      <mesh geometry={mouth}>
        <meshBasicMaterial color="#17344b" transparent opacity={isSpeaking ? 0 : 1} />
      </mesh>
      <mesh ref={mouthOpen} position={[0, -0.13, 0.382]} scale={[0.065, 0.004, 0.012]}>
        <sphereGeometry args={[1, 18, 14]} />
        <meshBasicMaterial color="#17344b" />
      </mesh>
      <mesh position={[-0.245, -0.075, 0.29]}>
        <sphereGeometry args={[0.06, 14, 10]} />
        <meshBasicMaterial color={emotion === 'concerned' || emotion === 'empathetic' ? '#c4d6f5' : '#f6b9c8'} transparent opacity={0.42} />
      </mesh>
      <mesh position={[0.245, -0.075, 0.29]}>
        <sphereGeometry args={[0.06, 14, 10]} />
        <meshBasicMaterial color={emotion === 'concerned' || emotion === 'empathetic' ? '#c4d6f5' : '#f6b9c8'} transparent opacity={0.42} />
      </mesh>
    </group>
  );
}

function Head({ emotion, state, reducedMotion, lowPower }) {
  const head = useRef();
  const tint = EMOTION_TINTS[emotion] || EMOTION_TINTS.idle;

  useFrame(({ clock }, delta) => {
    if (!head.current) return;
    const t = clock.getElapsedTime();
    const thinking = state === 'thinking';
    const curious = emotion === 'curious' || state === 'curious' || state === 'listening';
    const concerned = emotion === 'concerned' || emotion === 'empathetic' || state === 'concerned';
    const targetY = thinking ? Math.sin(t * 1.15) * 0.16 : Math.sin(t * 0.62) * 0.055;
    const targetZ = concerned ? 0.09 : curious ? -0.12 : Math.sin(t * 0.8) * 0.025;
    const targetX = state === 'speaking' ? Math.sin(t * 4.2) * 0.025 : Math.sin(t * 0.7) * 0.012;
    head.current.rotation.y = THREE.MathUtils.damp(head.current.rotation.y, reducedMotion ? 0 : targetY, 7, delta);
    head.current.rotation.z = THREE.MathUtils.damp(head.current.rotation.z, reducedMotion ? 0 : targetZ, 7, delta);
    head.current.rotation.x = THREE.MathUtils.damp(head.current.rotation.x, reducedMotion ? 0 : targetX, 7, delta);
  });

  return (
    <group ref={head} position={[0, 1.48, 0]}>
      {/* Clear outer helmet */}
      <mesh scale={[0.69, 0.61, 0.54]}>
        <sphereGeometry args={[1, 48, 36]} />
        {lowPower ? (
          <meshPhysicalMaterial color={tint} roughness={0.18} metalness={0.08} transparent opacity={0.82} transmission={0.72} thickness={0.2} ior={1.28} attenuationColor="#e7fbff" attenuationDistance={2} />
        ) : (
          <MeshTransmissionMaterial
            backside
            samples={3}
            resolution={256}
            thickness={0.28}
            roughness={0.1}
            transmission={0.98}
            ior={1.28}
            chromaticAberration={0.045}
            color={tint}
            attenuationColor="#e7fbff"
            attenuationDistance={2}
          />
        )}
      </mesh>
      {/* Soft face plate keeps the expression readable through the glass */}
      <mesh position={[0, -0.015, 0.105]} scale={[0.565, 0.43, 0.25]}>
        <sphereGeometry args={[1, 36, 28]} />
        <meshPhysicalMaterial color="#f3fbff" roughness={0.28} metalness={0.04} transparent opacity={0.72} />
      </mesh>
      <Face emotion={emotion} state={state} reducedMotion={reducedMotion} />
      {/* Top helmet seam */}
      <mesh position={[0, 0.42, 0.02]} rotation={[0.08, 0, 0]}>
        <torusGeometry args={[0.36, 0.012, 8, 48, Math.PI]} />
        <meshPhysicalMaterial color="#e5fbff" metalness={0.72} roughness={0.16} />
      </mesh>
      {/* Side audio / sensor pods */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 0.66, -0.02, 0]}>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.16, 0.16, 0.12, 32]} />
            <meshPhysicalMaterial color="#9bb9c7" metalness={0.78} roughness={0.2} />
          </mesh>
          <mesh position={[side * 0.067, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.105, 0.105, 0.025, 32]} />
            <meshStandardMaterial color="#8de8f5" emissive="#4fc8e2" emissiveIntensity={0.38} metalness={0.28} roughness={0.18} />
          </mesh>
          <mesh position={[side * 0.083, 0, 0]}>
            <torusGeometry args={[0.125, 0.012, 8, 32]} />
            <meshPhysicalMaterial color="#efffff" metalness={0.8} roughness={0.12} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Arm({ side, state, reducedMotion }) {
  const upper = useRef();
  const forearm = useRef();
  const isLeft = side === 'left';

  useFrame(({ clock }, delta) => {
    if (!upper.current || !forearm.current) return;
    const t = clock.getElapsedTime();
    const wave = state === 'greeting' && isLeft;
    const explain = state === 'speaking' || state === 'explaining';
    const celebrate = state === 'celebrating';
    const reassure = (state === 'concerned' || state === 'speaking') && isLeft;
    const listening = state === 'listening' && !isLeft;
    const curious = (state === 'curious' || state === 'listening') && isLeft;
    const targetUpper = reducedMotion ? (isLeft ? 0.12 : -0.12)
      : celebrate ? (isLeft ? 0.9 : -0.9) + Math.sin(t * 3) * 0.08
      : wave ? 0.72 + Math.sin(t * 5) * 0.18
      : reassure ? 0.34 + Math.sin(t * 1.5) * 0.04
      : listening ? -0.28 + Math.sin(t * 2.2) * 0.035
      : curious ? 0.42 + Math.sin(t * 2.4) * 0.045
      : (isLeft ? 0.12 : -0.12) + (explain ? Math.sin(t * 3.2 + (isLeft ? 0 : Math.PI)) * 0.2 : 0);
    const targetForearm = reducedMotion ? 0
      : celebrate ? Math.sin(t * 3.8) * 0.18
      : wave ? Math.sin(t * 5) * 0.22
      : explain ? Math.sin(t * 3.2) * 0.16 : 0;
    upper.current.rotation.z = THREE.MathUtils.damp(upper.current.rotation.z, targetUpper, 7, delta);
    forearm.current.rotation.z = THREE.MathUtils.damp(forearm.current.rotation.z, targetForearm, 8, delta);
  });

  const x = isLeft ? -1 : 1;
  return (
    <group position={[x * 0.39, 0.78, 0]}>
      <Joint position={[0, 0, 0]} scale={0.82} />
      <group ref={upper}>
        <mesh position={[x * 0.19, -0.17, 0]}>
          <capsuleGeometry args={[0.075, 0.26, 8, 16]} />
          <meshPhysicalMaterial color="#c9f0f5" metalness={0.22} roughness={0.16} transmission={0.68} transparent opacity={0.82} />
        </mesh>
        <Joint position={[x * 0.38, -0.34, 0]} scale={0.7} />
        <group ref={forearm} position={[x * 0.38, -0.34, 0]}>
          <mesh position={[x * 0.13, -0.13, 0]}>
            <capsuleGeometry args={[0.065, 0.22, 8, 16]} />
            <meshPhysicalMaterial color="#d9f8fb" metalness={0.28} roughness={0.15} transmission={0.72} transparent opacity={0.84} />
          </mesh>
          <mesh position={[x * 0.26, -0.28, 0]}>
            <sphereGeometry args={[0.085, 20, 16]} />
            <meshPhysicalMaterial color="#b8d9e2" metalness={0.65} roughness={0.22} />
          </mesh>
          {[0, 1, 2, 3].map((finger) => (
            <mesh key={finger} position={[x * (0.21 + finger * 0.035), -0.37 - Math.abs(1.5 - finger) * 0.012, 0.015]}>
              <capsuleGeometry args={[0.014, 0.075, 4, 8]} />
              <meshPhysicalMaterial color="#eafcff" metalness={0.35} roughness={0.18} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}

function Leg({ side, state, reducedMotion }) {
  const leg = useRef();
  const isLeft = side === 'left';

  useFrame(({ clock }, delta) => {
    if (!leg.current) return;
    const t = clock.getElapsedTime();
    const walking = state === 'wandering' || state === 'greeting' || state === 'celebrating';
    const stride = walking && !reducedMotion ? 0.16 : 0;
    const target = Math.sin(t * (walking ? 3.2 : 1.6) + (isLeft ? 0 : Math.PI)) * stride;
    leg.current.rotation.x = THREE.MathUtils.damp(leg.current.rotation.x, target, 7, delta);
  });

  return (
    <group ref={leg} position={[isLeft ? -0.17 : 0.17, -0.1, 0]}>
      <Joint position={[0, 0, 0]} scale={0.86} />
      <mesh position={[0, -0.25, 0]}>
        <capsuleGeometry args={[0.105, 0.34, 8, 18]} />
        <meshPhysicalMaterial color="#c9edf3" metalness={0.2} roughness={0.16} transmission={0.7} transparent opacity={0.84} />
      </mesh>
      <Joint position={[0, -0.48, 0]} scale={0.76} />
      <mesh position={[0, -0.63, 0.075]} scale={[1, 0.62, 1.35]}>
        <sphereGeometry args={[0.14, 24, 18]} />
        <meshPhysicalMaterial color="#d9f5f8" metalness={0.25} roughness={0.15} transmission={0.7} transparent opacity={0.88} />
      </mesh>
    </group>
  );
}

function CharacterRig({ emotion, state, reducedMotion, lowPower }) {
  const body = useRef();
  const tint = EMOTION_TINTS[emotion] || EMOTION_TINTS.idle;

  useFrame(({ clock }, delta) => {
    if (!body.current) return;
    const t = clock.getElapsedTime();
    const active = ['speaking', 'explaining', 'listening', 'greeting', 'celebrating', 'wandering'].includes(state);
    const reduced = reducedMotion;
    const targetY = reduced ? 0 : Math.sin(t * (active ? 2.2 : 1.45)) * (active ? 0.055 : 0.035);
    const targetX = reduced ? 0 : Math.sin(t * 0.38) * (state === 'wandering' ? 0.13 : 0.045);
    const targetRotY = reduced ? 0 : Math.sin(t * (active ? 0.82 : 0.45)) * (active ? 0.085 : 0.035);
    const targetRotZ = reduced ? 0 : Math.sin(t * 0.65) * (state === 'speaking' || state === 'explaining' ? 0.035 : 0.018);
    body.current.position.y = THREE.MathUtils.damp(body.current.position.y, targetY, 5, delta);
    body.current.position.x = THREE.MathUtils.damp(body.current.position.x, targetX, 4, delta);
    body.current.rotation.y = THREE.MathUtils.damp(body.current.rotation.y, targetRotY, 4, delta);
    body.current.rotation.z = THREE.MathUtils.damp(body.current.rotation.z, targetRotZ, 5, delta);
  });

  return (
    <group ref={body}>
      <Head emotion={emotion} state={state} reducedMotion={reducedMotion} lowPower={lowPower} />
      {/* Neck and collar */}
      <mesh position={[0, 0.81, 0]}>
        <cylinderGeometry args={[0.12, 0.15, 0.16, 24]} />
        <meshPhysicalMaterial color="#91aeba" metalness={0.76} roughness={0.22} />
      </mesh>
      <mesh position={[0, 0.7, 0]}>
        <torusGeometry args={[0.22, 0.035, 10, 32]} />
        <meshPhysicalMaterial color="#e7fbff" metalness={0.82} roughness={0.14} />
      </mesh>
      {/* Compact transparent chest */}
      <mesh position={[0, 0.39, 0]} scale={[0.37, 0.36, 0.25]}>
        <sphereGeometry args={[1, 36, 28]} />
        {lowPower ? (
          <meshPhysicalMaterial color={tint} roughness={0.2} metalness={0.06} transparent opacity={0.82} transmission={0.62} thickness={0.16} ior={1.3} attenuationColor="#dffaff" attenuationDistance={1.6} />
        ) : (
          <MeshTransmissionMaterial
            backside
            samples={2}
            resolution={192}
            thickness={0.2}
            roughness={0.16}
            transmission={0.9}
            ior={1.3}
            chromaticAberration={0.025}
            color={tint}
            attenuationColor="#dffaff"
            attenuationDistance={1.6}
          />
        )}
      </mesh>
      <mesh position={[0, 0.42, 0.235]}>
        <boxGeometry args={[0.24, 0.12, 0.018]} />
        <meshStandardMaterial color="#c9f8fb" metalness={0.25} roughness={0.2} emissive="#70dbe9" emissiveIntensity={0.12} />
      </mesh>
      <mesh position={[0, 0.42, 0.249]}>
        <circleGeometry args={[0.025, 20]} />
        <meshBasicMaterial color="#6bcbdc" />
      </mesh>
      <Arm side="left" state={state} reducedMotion={reducedMotion} />
      <Arm side="right" state={state} reducedMotion={reducedMotion} />
      <mesh position={[0, 0.03, 0]}>
        <sphereGeometry args={[0.24, 28, 20]} />
        <meshPhysicalMaterial color="#c8eaf0" metalness={0.24} roughness={0.18} transmission={0.68} transparent opacity={0.82} />
      </mesh>
      <Leg side="left" state={state} reducedMotion={reducedMotion} />
      <Leg side="right" state={state} reducedMotion={reducedMotion} />
    </group>
  );
}

function Scene({ emotion, state, reducedMotion, lowPower }) {
  return (
    <>
      <ambientLight intensity={1.15} />
      <hemisphereLight args={['#ffffff', '#c8d9e8', 1.1]} />
      <directionalLight position={[3, 5, 4]} intensity={2.1} />
      <pointLight position={[-3, 1, 2]} intensity={1.1} color="#8beaff" />
      <pointLight position={[3, 0, -2]} intensity={0.85} color="#ffd7e8" />
      <Suspense fallback={null}>
        <Float speed={reducedMotion ? 0 : lowPower ? 0.7 : 1.15} rotationIntensity={reducedMotion ? 0 : 0.035} floatIntensity={reducedMotion ? 0 : lowPower ? 0.07 : 0.12}>
          <CharacterRig emotion={emotion} state={state} reducedMotion={reducedMotion} lowPower={lowPower} />
        </Float>
      </Suspense>
    </>
  );
}

/**
 * MAX's character renderer.
 * Keeps the existing emotion/state/size/quality API while scaling safely on phones.
 */
export function Max3DCharacter({
  emotion = 'idle',
  state = 'idle',
  size = 300,
  quality = 'auto',
  className = ''
}) {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [lowPower, setLowPower] = useState(quality === 'low');

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const updateMotion = () => setReducedMotion(Boolean(motionQuery?.matches));
    const updatePower = () => setLowPower(quality === 'low' || window.innerWidth < 600);
    updateMotion();
    updatePower();
    motionQuery?.addEventListener?.('change', updateMotion);
    window.addEventListener('resize', updatePower);
    return () => {
      motionQuery?.removeEventListener?.('change', updateMotion);
      window.removeEventListener('resize', updatePower);
    };
  }, [quality]);

  const width = typeof size === 'number' ? `min(${size}px, 100%)` : size;
  const height = typeof size === 'number' ? size * 1.42 : '100%';

  return (
    <div
      className={`max-character relative mx-auto overflow-hidden ${className}`}
      style={{ width, height, minWidth: 0, maxWidth: '100%' }}
      role="img"
      aria-label={`MAX assistant character, ${emotion} expression, ${state} state`}
    >
      <Canvas
        camera={{ position: [0, 0.72, 4.35], fov: 38 }}
        dpr={lowPower ? 0.8 : [1, 1.35]}
        gl={{
          antialias: !lowPower,
          alpha: true,
          powerPreference: lowPower ? 'low-power' : 'default',
          stencil: false,
          depth: true,
          precision: lowPower ? 'mediump' : 'highp',
          failIfMajorPerformanceCaveat: false
        }}
        fallback={<div className="h-full w-full rounded-full bg-gradient-to-br from-cyan-50 via-white to-pink-50" />}
      >
        <Scene emotion={emotion} state={state} reducedMotion={reducedMotion} lowPower={lowPower} />
      </Canvas>
    </div>
  );
}

export default Max3DCharacter;
