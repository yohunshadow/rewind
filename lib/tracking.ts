import type { TrackPoint } from "./types";

export async function trackVideo(video: HTMLVideoElement, colorHint = true): Promise<TrackPoint[]> {
  const width = 240;
  const height = Math.max(1, Math.round((video.videoHeight / Math.max(1, video.videoWidth)) * width));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];

  const duration = Math.min(video.duration || 0, 8);
  if (!Number.isFinite(duration) || duration < 0.4) return [];

  const points: TrackPoint[] = [];
  let previous: Uint8ClampedArray | null = null;
  const step = 1 / 12;

  for (let t = 0; t <= duration; t += step) {
    await seek(video, t);
    ctx.drawImage(video, 0, 0, width, height);
    const frame = ctx.getImageData(0, 0, width, height).data;
    const blob = colorHint ? orangeBlob(frame, width, height) : null;
    const motion = previous ? motionBlob(frame, previous, width, height) : null;
    const hit = blob ?? motion;
    if (hit) points.push({ t, x: hit.x / width, y: hit.y / height });
    previous = new Uint8ClampedArray(frame);
  }

  await seek(video, 0);
  return points.length >= 4 ? points : [];
}

function orangeBlob(data: Uint8ClampedArray, width: number, height: number): { x: number; y: number } | null {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (r > 150 && g > 40 && g < 160 && b < 120 && r > g + 30 && r > b + 40) {
        sx += x;
        sy += y;
        n += 1;
      }
    }
  }
  if (n < 8) return null;
  return { x: sx / n, y: sy / n };
}

function motionBlob(
  data: Uint8ClampedArray,
  previous: Uint8ClampedArray,
  width: number,
  height: number,
): { x: number; y: number } | null {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      const diff =
        Math.abs(data[i] - previous[i]) + Math.abs(data[i + 1] - previous[i + 1]) + Math.abs(data[i + 2] - previous[i + 2]);
      if (diff > 48) {
        sx += x;
        sy += y;
        n += 1;
      }
    }
  }
  if (n < 10) return null;
  return { x: sx / n, y: sy / n };
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve) => {
    const onSeeked = () => {
      video.removeEventListener("seeked", onSeeked);
      resolve();
    };
    video.addEventListener("seeked", onSeeked);
    video.currentTime = Math.min(time, Math.max(0, (video.duration || time) - 0.01));
  });
}

export async function compressClip(file: Blob, maxSeconds = 8): Promise<Blob> {
  if (file.size <= 3.2 * 1024 * 1024 && file.type === "video/mp4") {
    const duration = await readDuration(file);
    if (duration <= maxSeconds + 0.2) return file;
  }

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  await video.play().catch(() => undefined);
  video.pause();
  await waitForMeta(video);

  const duration = Math.min(video.duration || maxSeconds, maxSeconds);
  const width = 640;
  const height = Math.round((video.videoHeight / Math.max(1, video.videoWidth)) * width);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    URL.revokeObjectURL(url);
    return file;
  }

  const stream = canvas.captureStream(16);
  const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp8") ? "video/webm;codecs=vp8" : "video/webm";
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 700_000 });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start();

  const started = performance.now();
  video.currentTime = 0;
  await video.play();
  await new Promise<void>((resolve) => {
    const draw = () => {
      ctx.drawImage(video, 0, 0, width, height);
      if (video.currentTime >= duration || performance.now() - started > (duration + 1.5) * 1000) {
        video.pause();
        resolve();
        return;
      }
      requestAnimationFrame(draw);
    };
    draw();
  });
  recorder.stop();
  await stopped;
  URL.revokeObjectURL(url);
  return new Blob(chunks, { type: "video/webm" });
}

function readDuration(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = video.duration;
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(99);
    };
    video.src = url;
  });
}

function waitForMeta(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 1) return Promise.resolve();
  return new Promise((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error("Could not read this video."));
  });
}
