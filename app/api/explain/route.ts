import { NextResponse } from "next/server";
import { explainDifference, publicGeminiError } from "@/lib/gemini";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { allowLiveAnalysis } from "@/lib/quota";
import type { ExperimentType } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  const limited = rateLimit(`explain:${clientKey(request)}`);
  if (!limited.ok) {
    return NextResponse.json(
      { error: "Too many requests from this network. Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSec) } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send a JSON body." }, { status: 400 });
  }

  const data = body as Record<string, unknown>;
  const type = data.type;
  if (type !== "projectile" && type !== "ramp" && type !== "pendulum") {
    return NextResponse.json({ error: "Unknown experiment type." }, { status: 400 });
  }
  const predicted = clipText(data.predicted);
  const measured = clipText(data.measured);
  const errorLabel = clipText(data.errorLabel);
  if (!predicted || !measured || !errorLabel) {
    return NextResponse.json({ error: "Missing comparison details." }, { status: 400 });
  }

  const gate = allowLiveAnalysis(clientKey(request));
  if (!gate.ok) {
    return NextResponse.json({ error: gate.message }, { status: 429, headers: { "Retry-After": String(gate.retryAfterSec) } });
  }

  try {
    const explanation = await explainDifference({
      type: type as ExperimentType,
      predicted,
      measured,
      errorLabel,
    });
    return NextResponse.json({ explanation });
  } catch (error) {
    const mapped = publicGeminiError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}

function clipText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > 500) return null;
  return text;
}
