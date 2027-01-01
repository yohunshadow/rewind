"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Environment } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

function GlassOrb({ reduced }: { reduced: boolean }) {
  const group = useRef<THREE.Group>(null);
  const target = useRef({ x: 0, y: 0 });

  useFrame((state) => {
    if (!group.current || reduced) return;
    target.current.x = state.pointer.y * 0.28;
    target.current.y = state.pointer.x * 0.45;
    group.current.rotation.x += (target.current.x - group.current.rotation.x) * 0.08;
    group.current.rotation.y += (target.current.y - group.current.rotation.y) * 0.08;
    group.current.position.y = Math.sin(state.clock.elapsedTime * 0.7) * 0.05;
  });

  const geo = useMemo(() => new THREE.SphereGeometry(1.05, 64, 64), []);

  return (
    <group ref={group}>
      <mesh geometry={geo}>
        <meshPhysicalMaterial
          color="#ffffff"
          transmission={1}
          thickness={1.4}
          roughness={0.04}
          ior={1.5}
          clearcoat={1}
          clearcoatRoughness={0.08}
          attenuationColor="#e7f4f8"
          attenuationDistance={2.4}
          envMapIntensity={1.15}
        />
      </mesh>
      <mesh position={[0.55, -0.15, -0.7]}>
        <sphereGeometry args={[0.28, 32, 32]} />
        <meshPhysicalMaterial color="#d8431e" roughness={0.35} />
      </mesh>
      <mesh position={[-0.7, 0.35, -0.85]}>
        <boxGeometry args={[0.34, 0.34, 0.34]} />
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
    <Canvas camera={{ position: [0, 0.15, 4.1], fov: 35 }} dpr={[1, 1.75]} gl={{ antialias: true, alpha: true }}>
      <color attach="background" args={["#f7fbfc"]} />
      <ambientLight intensity={0.9} />
      <directionalLight position={[3, 4, 2]} intensity={1.4} />
      <GlassOrb reduced={reduced} />
      <ContactShadows position={[0, -1.45, 0]} opacity={0.22} scale={8} blur={2.4} />
      <Environment files="/hdri/warehouse.hdr" />
    </Canvas>
  );
}
