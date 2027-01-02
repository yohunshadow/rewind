#!/usr/bin/env node
/**
 * Run the same Gemini extraction the app uses and write genuine results to
 * data/sample-extractions.json. Requires GEMINI_API_KEY. Does not invent output.
 * Safe to rerun: samples already in the JSON are skipped, and each success is saved.
 *
 *   GEMINI_API_KEY=... node scripts/precompute-samples.mjs
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { extractExperiment, geminiModel, isDailyQuotaError } from "../lib/extract.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const DEST = path.join(ROOT, "data", "sample-extractions.json");
const SAMPLES = [
  "projectile",
  "ramp",
  "pendulum",
  "projectile-verify",
  "ramp-verify",
  "pendulum-verify",
];

if (!process.env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY is not set.");
  process.exit(2);
}

const existing = await readExisting();
const samples = { ...(existing.samples ?? {}) };

for (const id of SAMPLES) {
  if (samples[id]) {
    process.stderr.write(`skip ${id}, already saved\n`);
    continue;
  }
  const file = path.join(ROOT, "public", "samples", `${id}.mp4`);
  const bytes = await readFile(file);
  try {
    const extraction = await extractWithRetry(id, bytes);
    samples[id] = extraction;
    await save(samples);
    process.stderr.write(`${id}: type=${extraction.type} usable=${extraction.usable} model=${extraction.model}\n`);
  } catch (error) {
    if (isDailyQuotaError(error)) {
      console.error(`Stopped on daily quota while extracting ${id}. Saved progress to ${DEST}.`);
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(3);
    }
    throw error;
  }
}

console.log(`wrote ${DEST}`);

async function extractWithRetry(id, bytes) {
  let delay = 4000;
  for (let attempt = 1; attempt <= 4; attempt++) {
    process.stderr.write(`extracting ${id} attempt ${attempt}...\n`);
    try {
      const started = Date.now();
      const extraction = await extractExperiment(bytes, "video/mp4", undefined, referenceFor(id));
      process.stderr.write(`${id} finished in ${Date.now() - started} ms\n`);
      return extraction;
    } catch (error) {
      if (isDailyQuotaError(error) || attempt === 4) throw error;
      process.stderr.write(`${id} transient error, retrying in ${delay} ms\n`);
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay *= 2;
    }
  }
  throw new Error(`Failed to extract ${id}`);
}

function referenceFor(id: string) {
  if (id.startsWith("projectile")) return "ruler 1 m";
  if (id.startsWith("ramp")) return "ruler 0.6 m";
  return "ruler 0.5 m";
}

async function readExisting() {
  try {
    return JSON.parse(await readFile(DEST, "utf8"));
  } catch {
    return { model: null, generatedAt: null, samples: {} };
  }
}

async function save(samples) {
  const out = {
    model: geminiModel(),
    generatedAt: new Date().toISOString(),
    samples,
  };
  await writeFile(DEST, JSON.stringify(out, null, 2) + "\n");
}
