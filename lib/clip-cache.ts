import { createHash } from "node:crypto";
import type { Extraction } from "./types";

const cache = new Map<string, Extraction>();

export function clipHash(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function getClipExtraction(hash: string): Extraction | undefined {
  return cache.get(hash);
}

export function setClipExtraction(hash: string, extraction: Extraction) {
  cache.set(hash, extraction);
}
