import { GoogleGenAI } from "@google/genai";

const INLINE_LIMIT = 8 * 1024 * 1024;

export const extractionSchema = {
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
};

export const EXTRACT_PROMPT = `You are measuring a short phone video of a classroom physics demonstration.
Decide whether the clip is usable. It is usable only when the camera is mostly still, the view is from the side, and the motion is a projectile or toss, a ramp slide, or a pendulum.
If it is not usable, set usable=false and write a short retake hint, for example "film from the side, keep the camera still".

If it is usable, set experiment_type to exactly one of projectile, ramp, pendulum.
Coordinates are normalized 0 to 1. Origin is the top-left. x grows right. y grows down.
Return about 10 to 16 positions of the moving object, spaced across the motion. Do not return more than 16. Timestamps are seconds from the start of the clip.
Record key events with timestamps: release, launch, apex, land, bottom, or stop, whichever apply.

Use any ruler, tile, or known object as a scale cue. meters_per_normalized_x is how many meters correspond to the full image width. If you cannot tell, set it to null and say so in notes.
Do not guess a ruler's length. Use only a length printed on the ruler or the reference length given below.

Estimate parameters:
- projectile: launch angle from horizontal in degrees, and initial speed in m/s
- ramp: incline angle in degrees, and kinetic friction coefficient
- pendulum: string length in meters, release angle in degrees, period in seconds, damping coefficient
Set unused parameter fields to null.
Return only JSON.`;

export function geminiModel() {
  return process.env.GEMINI_MODEL?.trim() || "gemini-helium";
}

export function fallbackModel() {
  const value = process.env.GEMINI_FALLBACK_MODEL?.trim();
  return value || "";
}

export function isDailyQuotaError(error) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const status = typeof error === "object" && error && "status" in error ? Number(error.status) : 0;
  const lower = message.toLowerCase();
  const quota = status === 429 || lower.includes("429") || lower.includes("quota") || lower.includes("resource_exhausted") || lower.includes("too_many_requests");
  const daily = lower.includes("per day") || lower.includes("daily") || lower.includes("rpd") || lower.includes("free tier");
  return quota && daily;
}

export class GeminiConfigError extends Error {}

function client() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new GeminiConfigError("GEMINI_API_KEY is not set on the server.");
  return new GoogleGenAI({ apiKey });
}

export async function extractExperiment(bytes, mimeType, onProgress, referenceLength) {
  const ai = client();
  const video = await videoInput(ai, bytes, mimeType);
  const primary = geminiModel();
  onProgress?.({ model: primary, fallback: false });
  try {
    return await extractWithModel(ai, video, primary, 180_000, false, referenceLength);
  } catch (error) {
    const fallback = fallbackModel();
    if (!fallback || fallback === primary || !isQuotaError(error)) throw error;
    console.error(`gemini quota on ${primary}, trying fallback ${fallback}`);
    onProgress?.({ model: fallback, fallback: true, primary });
    const lighter = lightenVideo(video);
    return await extractWithModel(ai, lighter, fallback, 90_000, true, referenceLength);
  } finally {
    if (video.fileName) void ai.files.delete({ name: video.fileName }).catch(() => undefined);
  }
}

function lightenVideo(video) {
  return {
    ...video,
    part: {
      ...video.part,
      processing: { type: "static", fps: 3 },
      resolution: "low",
    },
  };
}

async function extractWithModel(ai, video, model, timeoutMs, light = false, referenceLength) {
  const started = Date.now();
  const reference = referenceLength?.trim()
    ? `\nReference length: ${referenceLength.trim()}. Use this length for the visible ruler or reference object. Do not substitute a different ruler size.`
    : "\nReference length: none. If the ruler has no printed length, set meters_per_normalized_x to null.";
  const prompt = `${EXTRACT_PROMPT}${reference}${light ? "\nThis is a backup pass. Return about 8 to 10 positions, not more." : ""}`;
  const interaction = await withTimeout(
    ai.interactions.create({
      model,
      input: [video.part, { type: "text", text: prompt }],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: extractionSchema,
      },
      generation_config: { thinking_level: "minimal" },
    }),
    timeoutMs,
    "Gemini timed out while reading the clip.",
  );
  console.log(`gemini extract model=${model} ms=${Date.now() - started} inline=${video.part.data ? "yes" : "no"}`);
  return parseExtraction(interaction.output_text, model);
}

function isQuotaError(error) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const status = typeof error === "object" && error && "status" in error ? Number(error.status) : 0;
  const lower = message.toLowerCase();
  return status === 429 || lower.includes("429") || lower.includes("quota") || lower.includes("resource_exhausted") || lower.includes("too_many_requests") || lower.includes("rate limit");
}

export async function explainDifference(input) {
  const ai = client();
  const interaction = await withTimeout(
    ai.interactions.create({
      model: geminiModel(),
      input: `A student changed a ${input.type} setup and filmed a second take.
Predicted: ${input.predicted}
Measured from the second clip: ${input.measured}
The overlay is ${input.errorLabel}.
In two short sentences of plain English, explain the most likely physical reason they differ. Do not invent measurements that were not given.`,
      generation_config: { thinking_level: "minimal" },
    }),
    120_000,
    "Gemini timed out while explaining the difference.",
  );
  const text = interaction.output_text?.trim();
  if (!text) throw new Error("Gemini returned an empty explanation.");
  return text;
}

async function videoInput(ai, bytes, mimeType) {
  const type = mimeType || "video/mp4";
  // Small clips go inline. Files API upload plus ACTIVE polling was adding tens of seconds.
  if (bytes.byteLength <= INLINE_LIMIT) {
    return {
      fileName: undefined,
      part: {
        type: "video",
        data: Buffer.from(bytes).toString("base64"),
        mime_type: type,
        processing: { type: "static", fps: 5 },
        resolution: "low",
      },
    };
  }

  const blob = new Blob([new Uint8Array(bytes)], { type });
  const uploaded = await ai.files.upload({ file: blob, config: { mimeType: type } });
  const ready = await waitForFile(ai, uploaded.name, 30_000);
  return {
    fileName: ready.name,
    part: {
      type: "video",
      uri: ready.uri,
      mime_type: ready.mimeType || type,
      processing: { type: "static", fps: 5 },
      resolution: "low",
    },
  };
}

async function waitForFile(ai, name, budgetMs) {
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

function parseExtraction(text, model) {
  if (!text) throw new Error("Gemini returned an empty analysis.");
  const raw = JSON.parse(text);
  const type = raw.experiment_type;
  const parameters = raw.parameters ?? {};
  const scale = raw.scale ?? {};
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
          const t = num(event.t);
          if (typeof event.name !== "string" || t == null) return [];
          return [{ name: event.name, t }];
        })
      : [],
    positions: Array.isArray(raw.positions)
      ? raw.positions.flatMap((point) => {
          if (!point || typeof point !== "object") return [];
          const t = num(point.t);
          const x = num(point.x);
          const y = num(point.y);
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

function num(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function withTimeout(promise, ms, message) {
  return new Promise((resolve, reject) => {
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

export function publicGeminiError(error) {
  const message = error instanceof Error ? error.message : "Gemini request failed.";
  const status = typeof error === "object" && error && "status" in error ? String(error.status) : "";
  console.error("gemini error", { message, status, name: error instanceof Error ? error.name : typeof error });
  const lower = message.toLowerCase();
  if (error instanceof GeminiConfigError) {
    return { status: 503, message: "The server is missing GEMINI_API_KEY." };
  }
  if (status === "429" || lower.includes("quota") || lower.includes("resource_exhausted") || lower.includes("429") || lower.includes("too_many_requests") || lower.includes("rate limit")) {
    return { status: 429, message: "Gemini's free daily quota is used up, try a cached sample or come back later" };
  }
  if (lower.includes("api key") || lower.includes("401") || lower.includes("403") || lower.includes("permission")) {
    return { status: 502, message: "Gemini rejected the server API key." };
  }
  if (lower.includes("timeout") || lower.includes("timed out") || lower.includes("abort")) {
    return { status: 504, message: "Gemini took too long to read this clip. Try again with a shorter side-view recording." };
  }
  return { status: 502, message: "Gemini could not analyze this clip. Try a shorter side-view recording." };
}
