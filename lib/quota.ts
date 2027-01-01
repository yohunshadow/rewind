type Bucket = { count: number; resetAt: number };

const liveByIp = new Map<string, Bucket>();
let daily = { day: "", count: 0 };

const HOUR_MS = 60 * 60 * 1000;
const LIVE_PER_IP = 3;

export function dailyCap(): number {
  const raw = Number(process.env.GEMINI_DAILY_CAP ?? "15");
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 15;
}

export function allowLiveAnalysis(ip: string): { ok: boolean; retryAfterSec: number; message: string } {
  const now = Date.now();
  const ipBucket = liveByIp.get(ip);
  if (!ipBucket || ipBucket.resetAt <= now) {
    liveByIp.set(ip, { count: 0, resetAt: now + HOUR_MS });
  }
  const current = liveByIp.get(ip)!;
  if (current.count >= LIVE_PER_IP) {
    return {
      ok: false,
      retryAfterSec: Math.ceil((current.resetAt - now) / 1000),
      message: "This network has used its live Gemini analyses for the hour. Try a cached sample or come back later.",
    };
  }

  const day = pacificDay();
  if (daily.day !== day) daily = { day, count: 0 };
  if (daily.count >= dailyCap()) {
    return {
      ok: false,
      retryAfterSec: 3600,
      message: "Gemini's free daily quota is used up, try a cached sample or come back later",
    };
  }

  current.count += 1;
  daily.count += 1;
  return { ok: true, retryAfterSec: 0, message: "" };
}

function pacificDay(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
