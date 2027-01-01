import type { Extraction } from "./types";

const cache = new Map<string, Extraction>();

export const SAMPLE_FILES: Record<string, string> = {
  projectile: "projectile.mp4",
  ramp: "ramp.mp4",
  pendulum: "pendulum.mp4",
  "projectile-verify": "projectile-verify.mp4",
  "ramp-verify": "ramp-verify.mp4",
  "pendulum-verify": "pendulum-verify.mp4",
};

export function getCachedSample(id: string): Extraction | undefined {
  return cache.get(id);
}

export function setCachedSample(id: string, extraction: Extraction) {
  cache.set(id, extraction);
}
