import type { ExperimentType, ForceSample, SimParams, SimSample } from "./types";

export const G = 9.81;

export function defaultParams(type: ExperimentType): SimParams {
  if (type === "projectile") {
    return { type, angleDeg: 50, speed: 5.5, frictionMu: 0, damping: 0, lengthM: 1, duration: 2.2, g: G };
  }
  if (type === "ramp") {
    return { type, angleDeg: 28, speed: 0, frictionMu: 0.12, damping: 0, lengthM: 1.05, duration: 1.4, g: G };
  }
  return { type, angleDeg: 24, speed: 0, frictionMu: 0, damping: 0.08, lengthM: 0.7, duration: 6, g: G };
}

export function simulate(params: SimParams, dt = 1 / 60): SimSample[] {
  const samples: SimSample[] = [];
  const steps = Math.max(2, Math.ceil(params.duration / dt));
  for (let i = 0; i <= steps; i++) {
    const t = Math.min(params.duration, i * dt);
    samples.push(stateAt(params, t));
  }
  return samples;
}

export function stateAt(params: SimParams, t: number): SimSample {
  if (params.type === "projectile") return projectileAt(params, t);
  if (params.type === "ramp") return rampAt(params, t);
  return pendulumAt(params, t);
}

function projectileAt(params: SimParams, t: number): SimSample {
  const angle = (params.angleDeg * Math.PI) / 180;
  const vx0 = params.speed * Math.cos(angle);
  const vy0 = params.speed * Math.sin(angle);
  const flight = vy0 > 0 ? (2 * vy0) / params.g : 0.01;
  const tc = Math.min(t, flight);
  const x = vx0 * tc;
  const y = Math.max(0, vy0 * tc - 0.5 * params.g * tc * tc);
  const vx = t <= flight ? vx0 : 0;
  const vy = t <= flight ? vy0 - params.g * tc : 0;
  const forces: ForceSample[] = [{ name: "gravity", fx: 0, fy: -params.g }];
  if (t >= flight) forces.push({ name: "normal", fx: 0, fy: params.g });
  return { t, x, y, vx, vy, forces };
}

function rampAt(params: SimParams, t: number): SimSample {
  const angle = (params.angleDeg * Math.PI) / 180;
  const accel = Math.max(0, params.g * (Math.sin(angle) - params.frictionMu * Math.cos(angle)));
  const tEnd = accel > 1e-6 ? Math.sqrt((2 * params.lengthM) / accel) : params.duration;
  const tc = Math.min(t, tEnd);
  const s = Math.min(params.lengthM, 0.5 * accel * tc * tc);
  const v = t <= tEnd ? accel * tc : 0;
  // Ramp descends toward +x. Origin at the top.
  const x = s * Math.cos(angle);
  const y = -s * Math.sin(angle);
  const vx = v * Math.cos(angle);
  const vy = -v * Math.sin(angle);
  const n = params.g * Math.cos(angle);
  const friction = params.frictionMu * n;
  const forces: ForceSample[] = [
    { name: "gravity", fx: 0, fy: -params.g },
    { name: "normal", fx: -n * Math.sin(angle), fy: n * Math.cos(angle) },
    { name: "friction", fx: -friction * Math.cos(angle), fy: friction * Math.sin(angle) },
  ];
  return { t, x, y, vx, vy, forces };
}

function pendulumAt(params: SimParams, t: number): SimSample {
  const omega = Math.sqrt(params.g / Math.max(0.05, params.lengthM));
  const theta0 = (params.angleDeg * Math.PI) / 180;
  const decay = Math.exp(-params.damping * t);
  const theta = theta0 * decay * Math.cos(omega * t);
  const thetaDot = theta0 * decay * (-params.damping * Math.cos(omega * t) - omega * Math.sin(omega * t));
  const L = params.lengthM;
  const x = L * Math.sin(theta);
  const y = -L * Math.cos(theta);
  const vx = L * Math.cos(theta) * thetaDot;
  const vy = L * Math.sin(theta) * thetaDot;
  // Tension balances gravity along the string for the small-angle model, drawn along the string.
  const tension = params.g * Math.cos(theta) + L * thetaDot * thetaDot;
  const forces: ForceSample[] = [
    { name: "gravity", fx: 0, fy: -params.g },
    { name: "tension", fx: -tension * Math.sin(theta), fy: tension * Math.cos(theta) },
  ];
  return { t, x, y, vx, vy, forces };
}

export function landingPoint(params: SimParams): { x: number; y: number } | null {
  if (params.type !== "projectile") return null;
  const end = stateAt(params, params.duration);
  return { x: end.x, y: 0 };
}

export function sampleAt(samples: SimSample[], t: number): SimSample {
  if (samples.length === 0) {
    return { t, x: 0, y: 0, vx: 0, vy: 0, forces: [] };
  }
  if (t <= samples[0].t) return samples[0];
  const last = samples[samples.length - 1];
  if (t >= last.t) return last;
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const u = (t - a.t) / Math.max(1e-6, b.t - a.t);
  return {
    t,
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    vx: a.vx + (b.vx - a.vx) * u,
    vy: a.vy + (b.vy - a.vy) * u,
    forces: a.forces,
  };
}
