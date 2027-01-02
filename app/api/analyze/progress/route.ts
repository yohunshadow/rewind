import { NextResponse } from "next/server";
import { getProgress } from "@/lib/progress";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!id) return NextResponse.json({ error: "Missing progress id." }, { status: 400 });
  return NextResponse.json({ note: getProgress(id) ?? null });
}
