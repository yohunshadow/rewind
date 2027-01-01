import { GoogleGenAI } from "@google/genai";
import type { Extraction, ExperimentType } from "./types";

const INLINE_LIMIT = 8 * 1024 * 1024;

const extractionSchema = {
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
  required: [
    "usable",
    "retake_hint",
    "experiment_type",
    "confidence",
    "scale",
    "events",
    "positions",
    "parameters",
  ],
} as const;

const EXTRACT_PROMPT = `You are measuring a short phone video of a classroom physics demonstration.
Decide whether the clip is usable. It is usable only when the camera is mostly still, the view is from the side, and the motion is a projectile or toss, a ramp slide, or a pendulum.
If it is not usable, set usable=false and write a short retake hint, for example "film from the side, keep the camera still".

If it is usable, set experiment_type to exactly one of projectile, ramp, pendulum.
Coordinates are normalized 0 to 1. Origin is the top-left. x grows right. y grows down.
Sample the moving object about every 0.1 seconds while it moves. Timestamps are seconds from the start of the clip.
Record key events with timestamps: release, launch, apex, land, bottom, or stop, whichever apply.

Use any ruler, tile, or known object as a scale cue. meters_per_normalized_x is how many meters correspond to the full image width. If you cannot tell, set it to null and say so in notes.

Estimate parameters:
- projectile: launch angle from horizontal in degrees, and initial speed in m/s
- ramp: incline angle in degrees, and kinetic friction coefficient
- pendulum: string length in meters, release angle in degrees, period in seconds, damping coefficient
Set unused parameter fields to null.
Return only JSON.`;

export function geminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-helium";
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new GeminiConfigError("GEMINI_API_KEY is not set on the server.");
  }
  return new GoogleGenAI({ apiKey });
}

export class GeminiConfigError extends Error {}

export async function extractExperiment(bytes: Buffer, mimeType: string): Promise<Extraction> {
  const ai = getGeminiClient();
  const model = geminiModel();
  const video = await videoInput(ai, bytes, mimeType);

  const interaction = await withTimeout(
    ai.interactions.create({
      model,
      input: [video.part, { type: "text", text: EXTRACT_PROMPT }],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: extractionSchema,
      },
      generation_config: { thinking_level: "low" },
    }),
    45_000,
    "Gemini timed out while reading the clip.",
  );

  const parsed = parseExtraction(interaction.output_text, model);

  // Code execution is intentionally not awaited here. A second Gemini call with
  // code execution can retry for longer than the Vercel function limit, and the
  // playable motion is fitted locally from the extracted positions.
  if (video.fileName) {
    void ai.files.delete({ name: video.fileName }).catch(() => undefined);
  }

  return parsed;
}

export async function explainDifference(input: {
  type: ExperimentType;
  predicted: string;
  measured: string;
  errorLabel: string;
}): Promise<string> {
  const ai = getGeminiClient();
  const interaction = await withTimeout(
    ai.interactions.create({
    model: geminiModel(),
    input: `A student changed a ${input.type} setup and filmed a second take.
Predicted: ${input.predicted}
Measured from the second clip: ${input.measured}
The overlay is ${input.errorLabel}.
In two short sentences of plain English, explain the most likely physical reason they differ. Do not invent measurements that were not given.`,
    generation_config: { thinking_level: "low" },
    }),
    25_000,
    "Gemini timed out while explaining the difference.",
  );
  const text = interaction.output_text?.trim();
  if (!text) throw new Error("Gemini returned an empty explanation.");
  return text;
}

async function videoInput(ai: GoogleGenAI, bytes: Buffer, mimeType: string) {
  // The successful off-platform feasibility run uploaded the clip with the Files API.
  // Keep that path, but do not poll for a full minute. Small clips fall back to inline.
  try {
    const blob = new Blob([new Uint8Array(bytes)], { type: mimeType || "video/mp4" });
    const uploaded = await withTimeout(
      ai.files.upload({
        file: blob,
        config: { mimeType: mimeType || "video/mp4" },
      }),
      12_000,
      "Gemini file upload timed out.",
    );
    const ready = await waitForFile(ai, uploaded.name, 12_000);
    // Do not put the Files API resource name on the video part. Interactions
    // treats `name` as display_name, and STATIC processing rejects display_name.
    return {
      fileName: ready.name,
      part: {
        type: "video" as const,
        uri: ready.uri,
        mime_type: ready.mimeType || mimeType || "video/mp4",
        processing: { type: "static" as const, fps: 8 },
      },
    };
  } catch (error) {
    if (bytes.byteLength > INLINE_LIMIT) throw error;
    console.error("files api fallback to inline", error instanceof Error ? error.message : "unknown");
    return {
      fileName: undefined,
      part: {
        type: "video" as const,
        data: bytes.toString("base64"),
        mime_type: mimeType || "video/mp4",
        processing: { type: "static" as const, fps: 8 },
      },
    };
  }
}

async function waitForFile(ai: GoogleGenAI, name: string | undefined, budgetMs: number) {
  if (!name) throw new Error("Gemini did not return a file name.");
  const deadline = Date.now() + budgetMs;
  while (Date.now() < deadline) {
    const file = await ai.files.get({ name });
    const state = String(file.state ?? "");
    if (state === "ACTIVE" || state === "STATE_ACTIVE") return file;
    if (state === "FAILED") throw new Error("Gemini could not process the uploaded video.");
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error("Timed out waiting for Gemini to process the video.");
}

function parseExtraction(text: string | undefined, model: string): Extraction {
  if (!text) throw new Error("Gemini returned an empty analysis.");
  const raw = JSON.parse(text) as Record<string, unknown>;
  const type = raw.experiment_type;
  const parameters = (raw.parameters ?? {}) as Record<string, unknown>;
  const scale = (raw.scale ?? {}) as Record<string, unknown>;
  return {
    usable: Boolean(raw.usable),
    retakeHint: typeof raw.retake_hint === "string" ? raw.retake_hint : null,
    type: type === "projectile" || type === "ramp" || type === "pendulum" ? type : "unknown",
    confidence: num(raw.confidence) ?? 0,
    scale: {
      cue: typeof scale.cue === "string" ? scale.cue : "",
      metersPerNormX: num(scale.meters_per_normalized_x),
      notes: typeof scale.notes === "string" ? scale.notes : "",
    },
    events: Array.isArray(raw.events)
      ? raw.events.flatMap((event) => {
          if (!event || typeof event !== "object") return [];
          const item = event as Record<string, unknown>;
          const t = num(item.t);
          if (typeof item.name !== "string" || t == null) return [];
          return [{ name: item.name, t }];
        })
      : [],
    positions: Array.isArray(raw.positions)
      ? raw.positions.flatMap((point) => {
          if (!point || typeof point !== "object") return [];
          const item = point as Record<string, unknown>;
          const t = num(item.t);
          const x = num(item.x);
          const y = num(item.y);
          if (t == null || x == null || y == null) return [];
          return [{ t, x: clamp01(x), y: clamp01(y) }];
        })
      : [],
    parameters: {
      angleDeg: num(parameters.angle_deg),
      initialSpeed: num(parameters.initial_speed_m_s),
      frictionMu: num(parameters.friction_mu),
      damping: num(parameters.damping),
      lengthM: num(parameters.length_m),
      periodS: num(parameters.period_s),
    },
    model,
    fitNotes: null,
  };
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function publicGeminiError(error: unknown): { status: number; message: string } {
  const message = error instanceof Error ? error.message : "Gemini request failed.";
  const status = typeof error === "object" && error && "status" in error ? String((error as { status: unknown }).status) : "";
  console.error("gemini error", { message, status, name: error instanceof Error ? error.name : typeof error });
  const lower = message.toLowerCase();
  if (error instanceof GeminiConfigError) {
    return { status: 503, message: "The server is missing GEMINI_API_KEY." };
  }
  if (lower.includes("quota") || lower.includes("resource_exhausted") || lower.includes("429")) {
    return { status: 429, message: "Gemini quota is exhausted. Wait a minute and try again." };
  }
  if (lower.includes("api key") || lower.includes("401") || lower.includes("403") || lower.includes("permission")) {
    return { status: 502, message: "Gemini rejected the server API key." };
  }
  if (lower.includes("timeout") || lower.includes("timed out") || lower.includes("abort")) {
    return { status: 504, message: "Gemini took too long to read this clip. Try again with a shorter side-view recording." };
  }
  return { status: 502, message: "Gemini could not analyze this clip. Try a shorter side-view recording." };
}
