import { G, defaultParams } from "./physics";
import type { ExperimentType, Extraction, SimParams, TrackPoint } from "./types";

export type MetricPoint = { t: number; x: number; y: number };

export function fuseTracks(gemini: TrackPoint[], tracked: TrackPoint[] | null): TrackPoint[] {
  if (!tracked || tracked.length < 4) return gemini;
  if (!gemini.length) return tracked;
  return tracked.map((p) => {
    const g = nearest(gemini, p.t);
    if (!g) return p;
    return { t: p.t, x: p.x * 0.72 + g.x * 0.28, y: p.y * 0.72 + g.y * 0.28 };
  });
}

export function toMetric(points: TrackPoint[], metersPerNormX: number, aspect: number): MetricPoint[] {
  if (!points.length) return [];
  const origin = points[0];
  return points.map((p) => ({
    t: p.t,
    x: (p.x - origin.x) * metersPerNormX,
    // Image y grows downward. Physics y grows upward.
    y: (origin.y - p.y) * metersPerNormX * aspect,
  }));
}

export function fitParams(extraction: Extraction, metric: MetricPoint[], duration: number): SimParams {
  const type = extraction.type === "unknown" ? "projectile" : extraction.type;
  const base = defaultParams(type);
  base.duration = Math.max(0.6, duration);
  const g = extraction.parameters;

  if (type === "projectile") {
    const fitted = fitProjectile(metric);
    base.angleDeg = clamp(fitted?.angleDeg ?? g.angleDeg ?? base.angleDeg, 5, 85);
    base.speed = clamp(fitted?.speed ?? g.initialSpeed ?? base.speed, 0.4, 20);
    const flight = (2 * base.speed * Math.sin((base.angleDeg * Math.PI) / 180)) / G;
    base.duration = Math.max(base.duration, flight + 0.35);
    return base;
  }

  if (type === "ramp") {
    const fitted = fitRamp(metric);
    base.angleDeg = clamp(fitted?.angleDeg ?? g.angleDeg ?? base.angleDeg, 8, 55);
    base.frictionMu = clamp(fitted?.mu ?? g.frictionMu ?? base.frictionMu, 0, 0.8);
    if (metric.length) {
      const last = metric[metric.length - 1];
      base.lengthM = clamp(Math.hypot(last.x, last.y), 0.3, 3);
    }
    return base;
  }

  const fitted = fitPendulum(metric);
  base.lengthM = clamp(fitted?.lengthM ?? g.lengthM ?? base.lengthM, 0.15, 2.5);
  base.angleDeg = clamp(fitted?.angleDeg ?? g.angleDeg ?? base.angleDeg, 4, 60);
  base.damping = clamp(fitted?.damping ?? g.damping ?? base.damping, 0, 1.2);
  base.duration = Math.max(base.duration, 4);
  return base;
}

export function trajectoryError(
  predicted: { t: number; x: number; y: number }[],
  measured: MetricPoint[],
): { errorM: number; errorPct: number } {
  if (!predicted.length || !measured.length) return { errorM: 0, errorPct: 0 };
  let sum = 0;
  let n = 0;
  let span = 0;
  for (const m of measured) {
    const p = nearestMetric(predicted, m.t);
    if (!p) continue;
    sum += Math.hypot(p.x - m.x, p.y - m.y);
    span = Math.max(span, Math.hypot(m.x, m.y));
    n += 1;
  }
  const errorM = n ? sum / n : 0;
  const errorPct = span > 1e-4 ? (errorM / span) * 100 : 0;
  return { errorM, errorPct };
}

function fitProjectile(metric: MetricPoint[]): { angleDeg: number; speed: number } | null {
  if (metric.length < 4) return null;
  const airborne = metric.filter((p) => p.t <= metric[0].t + 1.6);
  if (airborne.length < 4) return null;
  // y = vy t - 0.5 g t^2, x = vx t, relative to first sample.
  const t0 = airborne[0].t;
  let sxx = 0;
  let sxy = 0;
  for (const p of airborne) {
    const t = p.t - t0;
    sxx += t * t;
    sxy += t * p.x;
  }
  const vx = sxx > 1e-6 ? sxy / sxx : 0;
  // Fit vy from y + 0.5 g t^2 = vy t
  let sy = 0;
  let st = 0;
  for (const p of airborne) {
    const t = p.t - t0;
    sy += t * (p.y + 0.5 * G * t * t);
    st += t * t;
  }
  const vy = st > 1e-6 ? sy / st : 0;
  const speed = Math.hypot(vx, vy);
  const angleDeg = (Math.atan2(vy, Math.max(1e-4, vx)) * 180) / Math.PI;
  if (!Number.isFinite(speed) || speed < 0.2) return null;
  return { angleDeg, speed };
}

function fitRamp(metric: MetricPoint[]): { angleDeg: number; mu: number } | null {
  if (metric.length < 4) return null;
  const dx = metric[metric.length - 1].x - metric[0].x;
  const dy = metric[metric.length - 1].y - metric[0].y;
  const angleDeg = (Math.atan2(-dy, Math.max(1e-4, dx)) * 180) / Math.PI;
  const angle = (angleDeg * Math.PI) / 180;
  // s = 0.5 a t^2
  let num = 0;
  let den = 0;
  const t0 = metric[0].t;
  for (const p of metric) {
    const t = p.t - t0;
    const s = Math.hypot(p.x - metric[0].x, p.y - metric[0].y);
    num += s * t * t;
    den += t * t * t * t;
  }
  const accel = den > 1e-8 ? (2 * num) / den : 0;
  const mu = Math.cos(angle) > 0.05 ? (Math.sin(angle) - accel / G) / Math.cos(angle) : 0;
  if (!Number.isFinite(angleDeg)) return null;
  return { angleDeg, mu };
}

function fitPendulum(metric: MetricPoint[]): { lengthM: number; angleDeg: number; damping: number } | null {
  if (metric.length < 6) return null;
  // Pivot is above the arc. Estimate length from the median radius to the highest point's vertical.
  const xs = metric.map((p) => p.x);
  const midX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const top = metric.reduce((best, p) => (p.y > best.y ? p : best));
  const radii = metric.map((p) => Math.hypot(p.x - midX, p.y - (top.y + 0.02)));
  const lengthM = median(radii);
  const angles = metric.map((p) => Math.atan2(p.x - midX, Math.max(0.02, top.y + lengthM - p.y)));
  const angleDeg = (Math.max(...angles.map(Math.abs)) * 180) / Math.PI;
  const period = estimatePeriod(metric, midX);
  const lengthFromPeriod = period ? (G * period * period) / (4 * Math.PI * Math.PI) : lengthM;
  return {
    lengthM: Number.isFinite(lengthFromPeriod) ? lengthFromPeriod : lengthM,
    angleDeg,
    damping: 0.08,
  };
}

function estimatePeriod(metric: MetricPoint[], midX: number): number | null {
  const crossings: number[] = [];
  for (let i = 1; i < metric.length; i++) {
    const a = metric[i - 1].x - midX;
    const b = metric[i].x - midX;
    if (a === 0 || a * b < 0) crossings.push(metric[i].t);
  }
  if (crossings.length < 3) return null;
  const gaps = [];
  for (let i = 1; i < crossings.length; i++) gaps.push(crossings[i] - crossings[i - 1]);
  return median(gaps) * 2;
}

function nearest(points: TrackPoint[], t: number): TrackPoint | null {
  if (!points.length) return null;
  return points.reduce((best, p) => (Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best));
}

function nearestMetric(points: { t: number; x: number; y: number }[], t: number) {
  if (!points.length) return null;
  return points.reduce((best, p) => (Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function metersPerNormX(extraction: Extraction, frameWidth: number, frameHeight: number): number {
  if (extraction.scale.metersPerNormX && extraction.scale.metersPerNormX > 0.05) {
    return extraction.scale.metersPerNormX;
  }
  // Fallback: assume the frame is about 1.6 m wide when no scale cue was read.
  void frameWidth;
  void frameHeight;
  return 1.6;
}

export function reconcileScale(
  type: ExperimentType,
  points: TrackPoint[],
  rulerScale: number,
  aspect: number,
): { metersPerNormX: number; note: string | null } {
  const gravity = type === "projectile" ? projectileScale(points, aspect) : type === "pendulum" ? pendulumScale(points, aspect) : null;
  if (!gravity) {
    return {
      metersPerNormX: rulerScale,
      note: type === "ramp" ? "Ramp scale uses the ruler, then g along the incline to estimate friction." : null,
    };
  }
  const ratio = rulerScale > 0 ? gravity / rulerScale : Infinity;
  if (ratio > 1.6 || ratio < 0.62) {
    return {
      metersPerNormX: gravity,
      note: `Ruler scale and gravity disagreed, so the scale was set from ${type === "pendulum" ? "the pendulum period" : "vertical acceleration under g"}.`,
    };
  }
  return { metersPerNormX: (rulerScale + gravity) / 2, note: null };
}

function projectileScale(points: TrackPoint[], aspect: number): number | null {
  if (points.length < 5) return null;
  const t0 = points[0].t;
  const startY = points[0].y;
  let apex = 0;
  for (let i = 1; i < points.length; i++) if (points[i].y < points[apex].y) apex = i;
  const flight = points.filter((p, i) => i <= apex || p.y < startY - 0.01);
  if (flight.length < 5) return null;
  // y_norm = a + b t + c t^2, image y grows downward.
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, sy = 0, sty = 0, st2y = 0;
  for (const p of flight) {
    const t = p.t - t0;
    const t2 = t * t;
    s0 += 1;
    s1 += t;
    s2 += t2;
    s3 += t2 * t;
    s4 += t2 * t2;
    sy += p.y;
    sty += t * p.y;
    st2y += t2 * p.y;
  }
  const c = solve3(s0, s1, s2, s1, s2, s3, s2, s3, s4, sy, sty, st2y);
  if (c == null || c < 0.02) return null;
  const accelNorm = 2 * c;
  const scale = G / (accelNorm * Math.max(0.2, aspect));
  return Number.isFinite(scale) && scale > 0.2 ? scale : null;
}

function pendulumScale(points: TrackPoint[], aspect: number): number | null {
  if (points.length < 6) return null;
  const xs = points.map((p) => p.x);
  const midX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const period = estimatePeriod(
    points.map((p) => ({ t: p.t, x: p.x, y: p.y })),
    midX,
  );
  if (!period) return null;
  const lengthM = (G * period * period) / (4 * Math.PI * Math.PI);
  const top = points.reduce((best, p) => (p.y < best.y ? p : best));
  const radii = points.map((p) => Math.hypot(p.x - midX, (p.y - top.y) * aspect));
  const radius = median(radii);
  if (radius < 0.02) return null;
  const scale = lengthM / radius;
  return Number.isFinite(scale) && scale > 0.2 ? scale : null;
}

function solve3(
  a11: number, a12: number, a13: number,
  a21: number, a22: number, a23: number,
  a31: number, a32: number, a33: number,
  b1: number, b2: number, b3: number,
): number | null {
  const det =
    a11 * (a22 * a33 - a23 * a32) -
    a12 * (a21 * a33 - a23 * a31) +
    a13 * (a21 * a32 - a22 * a31);
  if (Math.abs(det) < 1e-9) return null;
  const detC =
    a11 * (a22 * b3 - b2 * a32) -
    a12 * (a21 * b3 - b2 * a31) +
    b1 * (a21 * a32 - a22 * a31);
  return detC / det;
}

export function aspectFix(width: number, height: number): number {
  return width > 0 ? height / width : 9 / 16;
}

export type { ExperimentType };
