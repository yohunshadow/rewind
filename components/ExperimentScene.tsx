"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Line, OrbitControls } from "@react-three/drei";
import { useEffect, useMemo, useRef, type ElementRef } from "react";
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
  const bounds = useMemo(() => experimentBounds(params, samples, measured, verified), [params, samples, measured, verified]);
  return (
    <Canvas
      camera={{ position: [2.2, 1.4, 3.4], fov: 36, near: 0.05, far: 80 }}
      dpr={[1, 1.75]}
      gl={{ antialias: true, alpha: true }}
      onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
    >
      <ambientLight intensity={0.9} />
      <directionalLight position={[3, 5, 2]} intensity={1.35} />
      <hemisphereLight args={["#ffffff", "#e7eef1", 0.55]} />
      <SceneBody params={params} samples={samples} time={time} measured={measured} verified={verified} />
        <ContactShadows position={[bounds.center.x, bounds.minY - 0.02, 0]} opacity={0.16} scale={Math.max(3, bounds.radius * 2.2)} blur={2.8} />
      <Environment files="/hdri/warehouse.hdr" />
      <FrameCamera bounds={bounds} />
    </Canvas>
  );
}

type Bounds = { center: THREE.Vector3; radius: number; halfX: number; halfY: number; minY: number };

function FrameCamera({ bounds }: { bounds: Bounds }) {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const controls = useRef<ElementRef<typeof OrbitControls>>(null);
  const goal = useRef(new THREE.Vector3());
  const target = useRef(new THREE.Vector3());

  useEffect(() => {
    const fill = 0.76;
    const fov = (("fov" in camera ? camera.fov : 36) * Math.PI) / 180;
    const aspect = size.width / Math.max(1, size.height);
    const hFov = 2 * Math.atan(Math.tan(fov / 2) * aspect);
    const distV = bounds.halfY / Math.tan(fov / 2);
    const distH = bounds.halfX / Math.tan(hFov / 2);
    const distance = Math.max(1.1, Math.max(distV, distH) / fill);
    goal.current.set(bounds.center.x + distance * 0.16, bounds.center.y + distance * 0.12, bounds.center.z + distance * 0.98);
    target.current.copy(bounds.center);
  }, [bounds, camera, size.height, size.width]);

  useFrame(() => {
    camera.position.lerp(goal.current, 0.08);
    if (controls.current) {
      controls.current.target.lerp(target.current, 0.08);
      controls.current.update();
    } else {
      camera.lookAt(target.current);
    }
  });

  return <OrbitControls ref={controls} enablePan={false} minDistance={0.8} maxDistance={24} />;
}

function experimentBounds(params: SimParams, samples: SimSample[], measured?: Overlay, verified?: Overlay): Bounds {
  const points: THREE.Vector3[] = [];
  for (const sample of samples) {
    points.push(new THREE.Vector3(...worldPoint(params, sample.x, sample.y)));
  }
  const start = samples[0];
  if (start) {
    const point = worldPoint(params, start.x, start.y);
    points.push(new THREE.Vector3(point[0], point[1] - 0.55, 0));
    points.push(new THREE.Vector3(point[0], point[1] + 0.55, 0));
  }
  for (const track of [measured, verified]) {
    track?.forEach((point) => points.push(new THREE.Vector3(...worldPoint(params, point.x, point.y))));
  }
  if (params.type === "pendulum") points.push(new THREE.Vector3(0, params.lengthM + 0.2, 0));
  if (params.type === "ramp") {
    const angle = (params.angleDeg * Math.PI) / 180;
    points.push(new THREE.Vector3(0, params.lengthM * Math.sin(angle) + 0.2, 0));
    points.push(new THREE.Vector3(params.lengthM * Math.cos(angle), 0.1, 0));
  }
  const box = new THREE.Box3().setFromPoints(points.length ? points : [new THREE.Vector3()]);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const halfX = Math.max(0.4, size.x * 0.5 + 0.35);
  const halfY = Math.max(0.4, size.y * 0.5 + 0.28);
  const radius = Math.max(halfX, halfY);
  return { center, radius, halfX, halfY, minY: box.min.y };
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
  const trail = samples.filter((sample) => sample.t <= time).map((sample) => worldPoint(params, sample.x, sample.y));
  const predicted = samples.map((sample) => worldPoint(params, sample.x, sample.y));

  return (
    <group>
      <Apparatus params={params} />
      {predicted.length > 1 && <Line points={predicted} color="#9bb0b8" lineWidth={1.5} />}
      {trail.length > 1 && <Line points={trail} color="#d8431e" lineWidth={2.5} />}
      {measured && measured.length > 1 && (
        <Line points={measured.map((point) => worldPoint(params, point.x, point.y))} color="#1c4f86" lineWidth={2} />
      )}
      {verified && verified.length > 1 && (
        <Line points={verified.map((point) => worldPoint(params, point.x, point.y))} color="#0d6e52" lineWidth={2.5} />
      )}
      <GlassObject params={params} x={state.x} y={state.y} />
      <ForceArrows params={params} sample={state} />
    </group>
  );
}

function worldPoint(params: SimParams, x: number, y: number): [number, number, number] {
  if (params.type === "pendulum") return [x, y + params.lengthM + 0.2, 0];
  if (params.type === "ramp") return [x, y + params.lengthM * Math.sin((params.angleDeg * Math.PI) / 180) + 0.16, 0];
  return [x, y + 0.18, 0];
}

function GlassObject({ params, x, y }: { params: SimParams; x: number; y: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const point = worldPoint(params, x, y);
  useFrame(() => {
    if (!ref.current) return;
    ref.current.position.set(point[0], point[1], point[2]);
  });
  return (
    <mesh ref={ref} position={point}>
      <sphereGeometry args={[0.2, 48, 48]} />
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
      <mesh position={[(length * Math.cos(angle)) / 2, (length * Math.sin(angle)) / 2 + 0.02, 0]} rotation={[0, 0, -angle]}>
        <boxGeometry args={[length, 0.045, 0.46]} />
        <meshPhysicalMaterial color="#d7c2a4" roughness={0.45} />
      </mesh>
    );
  }
  if (params.type === "pendulum") {
    const pivotY = params.lengthM + 0.2;
    return (
      <mesh position={[0, pivotY, 0]}>
        <sphereGeometry args={[0.045, 16, 16]} />
        <meshStandardMaterial color="#1a1d1f" />
      </mesh>
    );
  }
  return (
    <mesh position={[0, 0.03, 0]}>
      <cylinderGeometry args={[0.035, 0.035, 0.05, 16]} />
      <meshStandardMaterial color="#1a1d1f" />
    </mesh>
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
        const length = Math.min(0.55, 0.16 + mag * 0.03);
        return <Arrow key={force.name} origin={origin} dir={dir} length={length} color={FORCE_COLOR[force.name]} />;
      })}
      {params.type === "pendulum" && <StringLine params={params} sample={sample} />}
    </group>
  );
}

function StringLine({ params, sample }: { params: SimParams; sample: SimSample }) {
  const bob = worldPoint(params, sample.x, sample.y);
  const pivot: [number, number, number] = [0, params.lengthM + 0.2, 0];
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
  const mid: [number, number, number] = [origin[0] + dir.x * length * 0.5, origin[1] + dir.y * length * 0.5, origin[2]];
  const tip: [number, number, number] = [origin[0] + dir.x * length, origin[1] + dir.y * length, origin[2]];
  return (
    <group>
      <mesh position={mid} quaternion={quat}>
        <cylinderGeometry args={[0.014, 0.014, length, 8]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={tip} quaternion={quat}>
        <coneGeometry args={[0.04, 0.09, 10]} />
        <meshStandardMaterial color={color} />
      </mesh>
    </group>
  );
}
