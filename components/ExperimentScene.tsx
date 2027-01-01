"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Environment, Line, OrbitControls } from "@react-three/drei";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { sampleAt, simulate } from "@/lib/physics";
import type { SimParams, SimSample } from "@/lib/types";

const FORCE_COLOR: Record<string, string> = {
  gravity: "#1c4f86",
  normal: "#0d6e52",
  friction: "#d8431e",
  tension: "#5b3aa8",
};

type Overlay = { t: number; x: number; y: number }[];

export function ExperimentScene({
  params,
  time,
  measured,
  verified,
}: {
  params: SimParams;
  time: number;
  measured?: Overlay;
  verified?: Overlay;
}) {
  const samples = useMemo(() => simulate(params), [params]);
  return (
    <Canvas camera={{ position: [2.4, 1.4, 3.2], fov: 38 }} dpr={[1, 1.75]} gl={{ antialias: true }}>
      <color attach="background" args={["#eef5f7"]} />
      <ambientLight intensity={0.8} />
      <directionalLight position={[4, 6, 3]} intensity={1.5} />
      <hemisphereLight args={["#ffffff", "#d5e2e6", 0.6]} />
      <SceneBody params={params} samples={samples} time={time} measured={measured} verified={verified} />
      <ContactShadows position={[0, -0.02, 0]} opacity={0.25} scale={10} blur={2.2} />
      <Environment files="/hdri/warehouse.hdr" />
      <OrbitControls enablePan={false} minDistance={1.6} maxDistance={7} />
    </Canvas>
  );
}

function SceneBody({
  params,
  samples,
  time,
  measured,
  verified,
}: {
  params: SimParams;
  samples: SimSample[];
  time: number;
  measured?: Overlay;
  verified?: Overlay;
}) {
  const state = sampleAt(samples, time);
  const trail = samples.filter((s) => s.t <= time).map((s) => worldPoint(params, s.x, s.y));
  const predicted = samples.map((s) => worldPoint(params, s.x, s.y));

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
        <circleGeometry args={[4.5, 64]} />
        <meshPhysicalMaterial color="#f7fbfc" roughness={0.35} metalness={0} />
      </mesh>
      <Apparatus params={params} />
      {predicted.length > 1 && <Line points={predicted} color="#9bb0b8" lineWidth={1.5} />}
      {trail.length > 1 && <Line points={trail} color="#d8431e" lineWidth={2.5} />}
      {measured && measured.length > 1 && (
        <Line points={measured.map((p) => worldPoint(params, p.x, p.y))} color="#1c4f86" lineWidth={2} />
      )}
      {verified && verified.length > 1 && (
        <Line points={verified.map((p) => worldPoint(params, p.x, p.y))} color="#0d6e52" lineWidth={2.5} />
      )}
      <GlassObject params={params} x={state.x} y={state.y} />
      <ForceArrows params={params} sample={state} />
    </group>
  );
}

function worldPoint(params: SimParams, x: number, y: number): [number, number, number] {
  if (params.type === "pendulum") return [x, y + params.lengthM + 0.15, 0];
  if (params.type === "ramp") return [x, y + params.lengthM * Math.sin((params.angleDeg * Math.PI) / 180) + 0.12, 0];
  return [x, y + 0.12, 0];
}

function GlassObject({ params, x, y }: { params: SimParams; x: number; y: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const point = worldPoint(params, x, y);
  useFrame(() => {
    if (!ref.current) return;
    ref.current.position.set(point[0], point[1], point[2]);
  });
  const radius = params.type === "ramp" ? 0.11 : 0.13;
  return (
    <mesh ref={ref} position={point}>
      {params.type === "ramp" ? <boxGeometry args={[0.22, 0.16, 0.16]} /> : <sphereGeometry args={[radius, 48, 48]} />}
      <meshPhysicalMaterial
        color="#ffffff"
        transmission={1}
        thickness={0.55}
        roughness={0.05}
        ior={1.5}
        clearcoat={0.8}
        attenuationColor="#e8f6fa"
        attenuationDistance={1.2}
      />
    </mesh>
  );
}

function Apparatus({ params }: { params: SimParams }) {
  if (params.type === "ramp") {
    const angle = (params.angleDeg * Math.PI) / 180;
    const length = params.lengthM;
    return (
      <mesh
        position={[(length * Math.cos(angle)) / 2, (length * Math.sin(angle)) / 2, 0]}
        rotation={[0, 0, -angle]}
      >
        <boxGeometry args={[length, 0.04, 0.42]} />
        <meshPhysicalMaterial color="#d7c2a4" roughness={0.45} />
      </mesh>
    );
  }
  if (params.type === "pendulum") {
    return <PendulumString params={params} />;
  }
  return (
    <mesh position={[0, 0.02, 0]}>
      <cylinderGeometry args={[0.03, 0.03, 0.04, 16]} />
      <meshStandardMaterial color="#1a1d1f" />
    </mesh>
  );
}

function PendulumString({ params }: { params: SimParams }) {
  const pivotY = params.lengthM + 0.15;
  return (
    <group>
      <mesh position={[0, pivotY, 0]}>
        <sphereGeometry args={[0.035, 16, 16]} />
        <meshStandardMaterial color="#1a1d1f" />
      </mesh>
    </group>
  );
}

function ForceArrows({ params, sample }: { params: SimParams; sample: SimSample }) {
  const origin = worldPoint(params, sample.x, sample.y);
  return (
    <group>
      {sample.forces.map((force) => {
        const mag = Math.hypot(force.fx, force.fy);
        if (mag < 0.05) return null;
        const dir = new THREE.Vector3(force.fx, force.fy, 0).normalize();
        const length = Math.min(0.7, 0.18 + mag * 0.035);
        return <Arrow key={force.name} origin={origin} dir={dir} length={length} color={FORCE_COLOR[force.name]} />;
      })}
      {params.type === "pendulum" && <StringLine params={params} sample={sample} />}
    </group>
  );
}

function StringLine({ params, sample }: { params: SimParams; sample: SimSample }) {
  const bob = worldPoint(params, sample.x, sample.y);
  const pivot: [number, number, number] = [0, params.lengthM + 0.15, 0];
  return <Line points={[pivot, bob]} color="#1a1d1f" lineWidth={1.5} />;
}

function Arrow({
  origin,
  dir,
  length,
  color,
}: {
  origin: [number, number, number];
  dir: THREE.Vector3;
  length: number;
  color: string;
}) {
  const quat = useMemo(() => {
    const q = new THREE.Quaternion();
    q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    return q;
  }, [dir]);
  const mid: [number, number, number] = [
    origin[0] + dir.x * length * 0.5,
    origin[1] + dir.y * length * 0.5,
    origin[2],
  ];
  const tip: [number, number, number] = [origin[0] + dir.x * length, origin[1] + dir.y * length, origin[2]];
  return (
    <group>
      <mesh position={mid} quaternion={quat}>
        <cylinderGeometry args={[0.012, 0.012, length, 8]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={tip} quaternion={quat}>
        <coneGeometry args={[0.035, 0.08, 10]} />
        <meshStandardMaterial color={color} />
      </mesh>
    </group>
  );
}
