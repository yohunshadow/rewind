#!/usr/bin/env node
/**
 * Real Gemini extraction check against generated clips with known physics.
 * Never substitutes canned model output.
 */
import { GoogleGenAI } from "@google/genai";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const MODEL = process.env.GEMINI_MODEL || "gemini-helium";
const key = process.env.GEMINI_API_KEY;
if (!key) {
  console.error("GEMINI_API_KEY is not set. Feasibility cannot run without a real key.");
  process.exit(2);
}

const ai = new GoogleGenAI({ apiKey: key });

const schema = {
  type: "object",
  properties: {
    usable: { type: "boolean" },
    retake_hint: { type: ["string", "null"] },
    experiment_type: { type: "string", enum: ["projectile", "ramp", "pendulum", "unknown"] },
    confidence: { type: "number" },
    scale: {
      type: "object",
      properties: {
        cue: { type: "string" },
        meters_per_normalized_x: { type: ["number", "null"] },
        notes: { type: "string" },
      },
      required: ["cue", "meters_per_normalized_x", "notes"],
    },
    events: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          t: { type: "number" },
        },
        required: ["name", "t"],
      },
    },
    positions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          t: { type: "number" },
          x: { type: "number" },
          y: { type: "number" },
        },
        required: ["t", "x", "y"],
      },
    },
    parameters: {
      type: "object",
      properties: {
        angle_deg: { type: ["number", "null"] },
        initial_speed_m_s: { type: ["number", "null"] },
        friction_mu: { type: ["number", "null"] },
        damping: { type: ["number", "null"] },
        length_m: { type: ["number", "null"] },
        period_s: { type: ["number", "null"] },
      },
      required: ["angle_deg", "initial_speed_m_s", "friction_mu", "damping", "length_m", "period_s"],
    },
  },
  required: ["usable", "retake_hint", "experiment_type", "confidence", "scale", "events", "positions", "parameters"],
};

const PROMPT = `You are measuring a short classroom physics clip filmed like a phone video.
Classify it as exactly one of: projectile, ramp, pendulum. If the camera is shaking, the view is not a clear side view, the object is lost, or the motion is not one of those three, set usable=false and give a concrete retake hint such as "film from the side, keep the camera still".

Coordinates: x and y are normalized 0-1, origin top-left, y increases downward. Sample the moving object at least every 0.1 seconds while it moves. Timestamps are seconds from the start of the clip.

Use the yellow centimeter ruler as the scale cue. Estimate:
- projectile: launch angle from horizontal (degrees) and initial speed (m/s)
- ramp: incline angle (degrees) and kinetic friction coefficient
- pendulum: string length (m), release angle (degrees), period (s), and a small damping coefficient

Return only the JSON object.`;

async function waitActive(file) {
  let current = file;
  for (let i = 0; i < 30; i++) {
    const state = current.state?.name || current.state;
    if (state === "ACTIVE") return current;
    if (state === "FAILED") throw new Error(`File processing failed: ${current.name}`);
    await new Promise((r) => setTimeout(r, 1500));
    current = await ai.files.get({ name: current.name });
  }
  throw new Error(`Timed out waiting for file ${file.name}`);
}

async function extract(clipPath) {
  const uploaded = await ai.files.upload({
    file: clipPath,
    config: { mimeType: "video/mp4" },
  });
  const ready = await waitActive(uploaded);
  const started = Date.now();
  const interaction = await ai.interactions.create({
    model: MODEL,
    input: [
      {
        type: "video",
        uri: ready.uri,
        mime_type: ready.mimeType || "video/mp4",
        processing: { type: "static", fps: 8 },
      },
      { type: "text", text: PROMPT },
    ],
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema,
    },
    generation_config: { thinking_level: "low" },
  });
  const elapsed_ms = Date.now() - started;
  try {
    await ai.files.delete({ name: ready.name });
  } catch {
    // Files expire on their own.
  }
  const text = interaction.output_text;
  if (!text) throw new Error("Empty Gemini response");
  return { result: JSON.parse(text), elapsed_ms, model: MODEL };
}

function nearest(samples, t) {
  return samples.reduce((best, s) => (Math.abs(s.t - t) < Math.abs(best.t - t) ? s : best));
}

function score(truth, result) {
  const typeOk = result.experiment_type === truth.type;
  const usableOk = result.usable === true;
  let posErr = null;
  if (Array.isArray(result.positions) && result.positions.length && truth.samples?.length) {
    const errs = [];
    for (const p of result.positions) {
      if (p.t < 0 || p.t > truth.duration_s) continue;
      const g = nearest(truth.samples, p.t);
      const dx = (p.x - g.x) * truth.width;
      const dy = (p.y - g.y) * truth.height;
      errs.push(Math.hypot(dx, dy));
    }
    if (errs.length) posErr = errs.reduce((a, b) => a + b, 0) / errs.length;
  }
  const param = {};
  if (truth.type === "projectile") {
    param.angle_err = absDiff(result.parameters?.angle_deg, truth.launch_angle_deg);
    param.speed_err = absDiff(result.parameters?.initial_speed_m_s, truth.launch_speed_m_s);
  } else if (truth.type === "ramp") {
    param.angle_err = absDiff(result.parameters?.angle_deg, truth.incline_angle_deg);
    param.mu_err = absDiff(result.parameters?.friction_mu, truth.friction_mu);
  } else if (truth.type === "pendulum") {
    param.length_err = absDiff(result.parameters?.length_m, truth.length_m);
    param.angle_err = absDiff(result.parameters?.angle_deg, truth.initial_angle_deg);
    param.period_err = absDiff(result.parameters?.period_s, truth.period_s);
  }
  return { typeOk, usableOk, mean_position_error_px: posErr, param, n_positions: result.positions?.length ?? 0 };
}

function absDiff(a, b) {
  if (typeof a !== "number" || typeof b !== "number") return null;
  return Math.abs(a - b);
}

const clips = [
  ["projectile", "public/samples/projectile.mp4", "scripts/ground_truth/projectile.json"],
  ["ramp", "public/samples/ramp.mp4", "scripts/ground_truth/ramp.json"],
  ["pendulum", "public/samples/pendulum.mp4", "scripts/ground_truth/pendulum.json"],
  ["unusable", "public/samples/unusable-shaky.mp4", null],
];

const report = { model: MODEL, clips: [] };
for (const [name, clip, truthPath] of clips) {
  process.stderr.write(`extracting ${name}...\n`);
  try {
    const { result, elapsed_ms } = await extract(path.join(ROOT, clip));
    const entry = { name, elapsed_ms, result };
    if (truthPath) {
      const truth = JSON.parse(fs.readFileSync(path.join(ROOT, truthPath), "utf8"));
      entry.score = score(truth, result);
    } else {
      entry.score = { usable: result.usable, retake_hint: result.retake_hint, experiment_type: result.experiment_type };
    }
    report.clips.push(entry);
    console.error(JSON.stringify(entry.score));
  } catch (err) {
    report.clips.push({ name, error: String(err?.message || err) });
    console.error(name, err);
  }
}

const out = path.join(ROOT, "scripts", "feasibility-report.json");
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
