import { NextResponse } from "next/server";
import { extractExperiment, publicGeminiError } from "@/lib/gemini";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export async function POST(request: Request) {
  const limited = rateLimit(`analyze:${clientKey(request)}`);
  if (!limited.ok) {
    return NextResponse.json(
      { error: "Too many analyses from this network. Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSec) } },
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Send the clip as multipart form data." }, { status: 400 });
  }

  const file = form.get("video");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Attach a video clip." }, { status: 400 });
  }
  if (!ALLOWED.has(file.type)) {
    return NextResponse.json({ error: "Use an MP4, WebM, or QuickTime clip." }, { status: 415 });
  }
  if (file.size <= 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Keep the clip under 4 MB. Trim it to 3–8 seconds." }, { status: 413 });
  }

  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const extraction = await extractExperiment(bytes, file.type);
    return NextResponse.json({ extraction });
  } catch (error) {
    const mapped = publicGeminiError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
