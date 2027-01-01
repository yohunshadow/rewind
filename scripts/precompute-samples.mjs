#!/usr/bin/env node
/**
 * Run the same Gemini extraction the app uses and write genuine results to
 * data/sample-extractions.json. Requires GEMINI_API_KEY. Does not invent output.
 *
 *   GEMINI_API_KEY=... node scripts/precompute-samples.mjs
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { extractExperiment, geminiModel } from "../lib/extract.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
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

const samples = {};
for (const id of SAMPLES) {
  const file = path.join(ROOT, "public", "samples", `${id}.mp4`);
  process.stderr.write(`extracting ${id}...\n`);
  const bytes = await readFile(file);
  const started = Date.now();
  const extraction = await extractExperiment(bytes, "video/mp4");
  samples[id] = extraction;
  process.stderr.write(
    `${id}: type=${extraction.type} usable=${extraction.usable} ms=${Date.now() - started}\n`,
  );
}

const out = {
  model: geminiModel(),
  generatedAt: new Date().toISOString(),
  samples,
};
const dest = path.join(ROOT, "data", "sample-extractions.json");
await writeFile(dest, JSON.stringify(out, null, 2) + "\n");
console.log(`wrote ${dest}`);
