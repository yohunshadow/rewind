"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { Environment } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

const GLASS = {
  color: "#ffffff",
  transmission: 1,
  thickness: 1.4,
  roughness: 0.04,
  ior: 1.5,
  clearcoat: 1,
  clearcoatRoughness: 0.08,
  attenuationColor: "#e7f4f8",
  attenuationDistance: 2.4,
  envMapIntensity: 1.15,
} as const;

function arcPoint(t: number): [number, number, number] {
  const x = -1.05 + t * 1.15;
  const y = -0.55 + Math.sin(t * Math.PI) * 1.05;
  return [x, y, -0.15];
}

function GlassFlight({ reduced }: { reduced: boolean }) {
  const group = useRef<THREE.Group>(null);
  const lead = useRef<THREE.Mesh>(null);
  const ghosts = useRef<THREE.Mesh[]>([]);
  const target = useRef({ x: 0, y: 0 });
  const pulse = useRef(0);
  const leadGeo = useMemo(() => new THREE.SphereGeometry(0.92, 64, 64), []);
  const ghostGeo = useMemo(() => new THREE.SphereGeometry(0.22, 32, 32), []);

  useFrame((state) => {
    if (!group.current) return;
    if (!reduced) {
      target.current.x = state.pointer.y * 0.16;
      target.current.y = state.pointer.x * 0.22;
      group.current.rotation.x += (target.current.x - group.current.rotation.x) * 0.08;
      group.current.rotation.y += (target.current.y - group.current.rotation.y) * 0.08;
      group.current.position.y = Math.sin(state.clock.elapsedTime * 0.7) * 0.04;
    }
    pulse.current *= 0.9;
    if (lead.current) lead.current.scale.setScalar(1 + pulse.current * 0.06);
    const travel = reduced ? 0.72 : (Math.sin(state.clock.elapsedTime * 0.55) + 1) / 2;
    ghosts.current.forEach((mesh, index) => {
      if (!mesh) return;
      const point = arcPoint(Math.max(0.05, travel - (index + 1) * 0.18));
      mesh.position.set(point[0], point[1], point[2] - index * 0.04);
    });
  });

  return (
    <group
      ref={group}
      onPointerDown={() => {
        if (!reduced) pulse.current = 1;
      }}
    >
      {Array.from({ length: 3 }, (_, index) => (
        <mesh
          key={index}
          geometry={ghostGeo}
          ref={(node) => {
            if (node) ghosts.current[index] = node;
          }}
        >
          <meshPhysicalMaterial {...GLASS} thickness={0.7} />
        </mesh>
      ))}
      <mesh ref={lead} geometry={leadGeo} position={[0.42, -0.12, 0.25]}>
        <meshPhysicalMaterial {...GLASS} />
      </mesh>
      <mesh position={[0.48, -0.32, -0.55]}>
        <sphereGeometry args={[0.26, 32, 32]} />
        <meshPhysicalMaterial color="#d8431e" roughness={0.35} />
      </mesh>
      <mesh position={[-0.15, 0.42, -0.7]}>
        <boxGeometry args={[0.3, 0.3, 0.3]} />
        <meshPhysicalMaterial color="#1c4f86" roughness={0.4} />
      </mesh>
    </group>
  );
}

export function GlassHero() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    setReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);
  return (
    <Canvas
      camera={{ position: [0, 0.02, 5.8], fov: 34 }}
      dpr={[1, 1.75]}
      gl={{ antialias: true, alpha: true, premultipliedAlpha: false }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0);
      }}
    >
      <ambientLight intensity={0.9} />
      <directionalLight position={[3, 4, 2]} intensity={1.4} />
      <GlassFlight reduced={reduced} />
      <Environment files="/hdri/warehouse.hdr" />
    </Canvas>
  );
}
