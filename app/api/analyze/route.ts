import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { extractExperiment, geminiModel, publicGeminiError } from "@/lib/gemini";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { getCachedSample, SAMPLE_FILES, setCachedSample } from "@/lib/sample-cache";
import precomputed from "@/data/sample-extractions.json";
import type { Extraction } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED = new Set(["video/mp4", "video/webm", "video/quicktime", "application/octet-stream", ""]);

export async function POST(request: Request) {
  const started = Date.now();
  try {
    const limited = rateLimit(`analyze:${clientKey(request)}`);
    if (!limited.ok) {
      return jsonError("Too many analyses from this network. Try again in a few minutes.", 429, {
        "Retry-After": String(limited.retryAfterSec),
      });
    }

    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      return await analyzeSample(request, started);
    }
    return await analyzeUpload(request, started);
  } catch (error) {
    console.error("analyze failed", error instanceof Error ? error.message : "unknown");
    const mapped = publicGeminiError(error);
    return jsonError(mapped.message, mapped.status);
  }
}

async function analyzeSample(request: Request, started: number) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Send a sample id as JSON.", 400);
  }
  const sample = typeof body === "object" && body && "sample" in body ? String((body as { sample: unknown }).sample) : "";
  const live = typeof body === "object" && body && "live" in body ? Boolean((body as { live: unknown }).live) : false;
  const fileName = SAMPLE_FILES[sample];
  if (!fileName) return jsonError("Unknown sample clip.", 400);

  if (!live) {
    const stored = precomputedSample(sample);
    if (stored) {
      console.log(`analyze sample=${sample} cache=precomputed ms=${Date.now() - started}`);
      return NextResponse.json({ extraction: stored, cached: true, source: "precomputed" });
    }
    const cached = getCachedSample(`${geminiModel()}:${sample}`);
    if (cached) {
      console.log(`analyze sample=${sample} cache=hit ms=${Date.now() - started}`);
      return NextResponse.json({ extraction: cached, cached: true, source: "memory" });
    }
  }

  const bytes = await readSample(fileName, request);
  const extraction = await extractExperiment(bytes, "video/mp4");
  setCachedSample(`${geminiModel()}:${sample}`, extraction);
  console.log(`analyze sample=${sample} cache=miss ms=${Date.now() - started}`);
  return NextResponse.json({ extraction, cached: false });
}

async function analyzeUpload(request: Request, started: number) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Send the clip as multipart form data.", 400);
  }

  const file = form.get("video");
  if (!(file instanceof File)) return jsonError("Attach a video clip.", 400);
  if (!ALLOWED.has(file.type)) return jsonError("Use an MP4, WebM, or QuickTime clip.", 415);
  if (file.size <= 0 || file.size > MAX_BYTES) {
    return jsonError("Keep the clip under 4 MB. Trim it to 3–8 seconds.", 413);
  }

  const mime = file.type && file.type !== "application/octet-stream" ? file.type : "video/mp4";
  const bytes = Buffer.from(await file.arrayBuffer());
  const extraction = await extractExperiment(bytes, mime);
  console.log(`analyze upload bytes=${bytes.byteLength} ms=${Date.now() - started}`);
  return NextResponse.json({ extraction, cached: false });
}

async function readSample(fileName: string, request: Request): Promise<Buffer> {
  const local = path.join(process.cwd(), "public", "samples", fileName);
  try {
    return await readFile(local);
  } catch {
    const url = new URL(`/samples/${fileName}`, request.url);
    const response = await fetch(url);
    if (!response.ok) throw new Error("Sample clip is missing on the server.");
    return Buffer.from(await response.arrayBuffer());
  }
}

function precomputedSample(sample: string): Extraction | null {
  const record = precomputed as {
    model?: string | null;
    samples?: Record<string, Extraction>;
  };
  const extraction = record.samples?.[sample];
  if (!extraction || !record.model) return null;
  if (record.model !== geminiModel()) return null;
  return extraction;
}

function jsonError(message: string, status: number, headers?: Record<string, string>) {
  return NextResponse.json({ error: message }, { status, headers });
}
