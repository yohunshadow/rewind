"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable } from "@/components/Pressable";
import { aspectFix, fitParams, fuseTracks, metersPerNormX, reconcileScale, toMetric, trajectoryError } from "@/lib/fit";
import { simulate } from "@/lib/physics";
import { decodeExperiment, encodeExperiment } from "@/lib/share";
import { compressClip, trackVideo } from "@/lib/tracking";
import type { Extraction, ExperimentType, SavedExperiment, SimParams, TrackPoint } from "@/lib/types";

const ExperimentScene = dynamic(() => import("@/components/ExperimentScene").then((m) => m.ExperimentScene), {
  ssr: false,
  loading: () => <div className="scene-wrap" />,
});

const SAMPLES = [
  { id: "projectile", label: "Tossed ball", src: "/samples/projectile.mp4", verify: "/samples/projectile-verify.mp4" },
  { id: "ramp", label: "Ramp slide", src: "/samples/ramp.mp4", verify: "/samples/ramp-verify.mp4" },
  { id: "pendulum", label: "Pendulum", src: "/samples/pendulum.mp4", verify: "/samples/pendulum-verify.mp4" },
] as const;

export function Lab() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [clipBlob, setClipBlob] = useState<Blob | null>(null);
  const [sampleId, setSampleId] = useState<string | null>(null);
  const [status, setStatus] = useState("Choose a sample, upload a clip, or record 3–8 seconds.");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [extraction, setExtraction] = useState<Extraction | null>(null);
  const [measured, setMeasured] = useState<SimParams | null>(null);
  const [params, setParams] = useState<SimParams | null>(null);
  const [fused, setFused] = useState<{ t: number; x: number; y: number }[]>([]);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [verifyTrack, setVerifyTrack] = useState<{ t: number; x: number; y: number }[] | null>(null);
  const [verifyLabel, setVerifyLabel] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [scaleM, setScaleM] = useState(1.6);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [cachedNote, setCachedNote] = useState<string | null>(null);
  const [modelNote, setModelNote] = useState("Reading the clip with Gemini Helium…");
  const [referenceLength, setReferenceLength] = useState("ruler 30 cm");
  const [scaleNote, setScaleNote] = useState<string | null>(null);
  const recordRef = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const token = query.get("e");
    if (token) {
      const saved = decodeExperiment(token);
      if (saved) restore(saved);
      else setError("This share link could not be read.");
      return;
    }
    const sample = query.get("sample");
    const found = SAMPLES.find((item) => item.id === sample);
    if (found) void loadSample(found.src, found.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!playing || !params) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setTime((current) => {
        const next = current + dt;
        if (next >= params.duration) {
          setPlaying(false);
          return params.duration;
        }
        return next;
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, params]);

  const duration = params?.duration ?? 1;

  useEffect(() => {
    if (!busy) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 500);
    return () => window.clearInterval(timer);
  }, [busy]);

  async function loadSample(src: string, id?: string) {
    setError(null);
    setStatus("Loading sample clip…");
    const response = await fetch(src);
    const blob = await response.blob();
    setClip(blob, src);
    setSampleId(id ?? null);
    setStatus("Sample ready. Analyze it to rebuild the experiment.");
  }

  function setClip(blob: Blob, url?: string) {
    if (clipUrl && clipUrl.startsWith("blob:")) URL.revokeObjectURL(clipUrl);
    const next = url ?? URL.createObjectURL(blob);
    setClipBlob(blob);
    setClipUrl(next);
    if (!url) setSampleId(null);
    setExtraction(null);
    setParams(null);
    setMeasured(null);
    setVerifyTrack(null);
    setVerifyLabel(null);
    setExplanation(null);
    setShareUrl(null);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      setStatus("Preparing the clip…");
      const compressed = await compressClip(file);
      setClip(compressed);
      setStatus("Clip ready. Analyze it to rebuild the experiment.");
    } catch {
      setError("That file could not be read as a video.");
    } finally {
      setBusy(false);
    }
  }

  async function record() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      const mime = MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "";
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
        void onFile(new File([blob], "take.webm", { type: blob.type }));
      };
      recordRef.current = recorder;
      recorder.start();
      setRecording(true);
      setStatus("Recording… stop within 8 seconds.");
      window.setTimeout(() => {
        if (recordRef.current?.state === "recording") recordRef.current.stop();
      }, 8000);
    } catch {
      setError("Camera access was blocked. Upload a clip or use a sample.");
    }
  }

  function stopRecord() {
    if (recordRef.current?.state === "recording") recordRef.current.stop();
    setRecording(false);
  }

  async function analyze(blob: Blob, mode: "primary" | "verify", forcedSample?: string, live = false) {
    setBusy(true);
    setError(null);
    setCachedNote(null);
    setModelNote("Reading the clip with Gemini Helium…");
    setStatus(mode === "verify" ? "Uploading the second take…" : "Uploading the clip…");
    try {
      const sampleKey = forcedSample ?? (mode === "primary" ? sampleId : null);
      const progressId = crypto.randomUUID();
      const poll = window.setInterval(() => {
        void fetch(`/api/analyze/progress?id=${progressId}`)
          .then((response) => response.json())
          .then((payload: { note?: string | null }) => {
            if (payload.note) setModelNote(payload.note);
          })
          .catch(() => undefined);
      }, 1000);
      let response: Response;
      try {
        if (sampleKey) {
          setStatus(live ? "Gemini is reading the clip…" : "Loading the Gemini analysis…");
          response = await fetch("/api/analyze", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sample: sampleKey, live, progressId, referenceLength }),
          });
        } else {
          const prepared = await compressClip(blob);
          setStatus("Gemini is reading the clip…");
          const form = new FormData();
          const ext = prepared.type.includes("webm") ? "webm" : prepared.type.includes("quicktime") ? "mov" : "mp4";
          form.set("video", new File([prepared], `clip.${ext}`, { type: prepared.type || "video/mp4" }));
          form.set("progressId", progressId);
          form.set("referenceLength", referenceLength);
          response = await fetch("/api/analyze", { method: "POST", body: form });
        }
      } finally {
        window.clearInterval(poll);
      }
      const payload = await readAnalyzeResponse(response, (note) => setModelNote(note));
      if (!response.ok || payload.error) throw new Error(payload.error || "Analysis failed.");
      const next = payload.extraction as Extraction;
      if (payload.cached) setCachedNote(`Analyzed by Gemini, cached. Model: ${next.model}.`);
      else setCachedNote(`Model: ${next.model}.`);
      if (!next.usable || next.type === "unknown") {
        setError(next.retakeHint || "Film from the side and keep the camera still.");
        setStatus("That clip needs another take.");
        return;
      }

      const video = videoRef.current;
      let tracked: TrackPoint[] = [];
      if (video && mode === "primary") {
        setStatus("Building the 3D lab…");
        tracked = await trackVideo(video);
      }

      const width = video?.videoWidth || 960;
      const height = video?.videoHeight || 540;
      const ruler = metersPerNormX(next, width, height);
      const fusedTrack = fuseTracks(next.positions, tracked);
      const reconciled = reconcileScale(next.type, fusedTrack, ruler, aspectFix(width, height));
      const meters = reconciled.metersPerNormX;
      setScaleNote(reconciled.note);
      const metric = toMetric(fusedTrack, meters, aspectFix(width, height));
      const fitted = fitParams(next, metric, video?.duration || 4);

      if (mode === "primary") {
        setExtraction(next);
        setMeasured(fitted);
        setParams(fitted);
        setFused(metric);
        setScaleM(meters);
        setTime(0);
        setPlaying(true);
        setStatus(`Rebuilt a ${next.type} from the clip.`);
      } else if (params && measured) {
        const predicted = simulate(params).map((s) => ({ t: s.t, x: s.x, y: s.y }));
        const err = trajectoryError(predicted, metric);
        const label = `off by ${(err.errorM * 100).toFixed(1)} cm / ${err.errorPct.toFixed(0)}%`;
        setVerifyTrack(metric);
        setVerifyLabel(label);
        setStatus("Asking Gemini why the takes differ…");
        const explain = await fetch("/api/explain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: params.type,
            predicted: describe(params),
            measured: describe(fitted),
            errorLabel: label,
          }),
        });
        const explained = await readApiJson(explain);
        if (!explain.ok) throw new Error(explained.error || "Could not explain the difference.");
        setExplanation(explained.explanation ?? null);
        setStatus("Second take overlaid on the prediction.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analysis failed.");
      setStatus("The analysis did not finish.");
    } finally {
      setBusy(false);
    }
  }

  function restore(saved: SavedExperiment) {
    setParams(saved.params);
    setMeasured(saved.measured);
    setFused(saved.fusedTrack);
    setScaleM(saved.scaleM);
    setTime(0);
    if (saved.verify) {
      setVerifyTrack(saved.verify.track);
      setVerifyLabel(saved.verify.label);
      setExplanation(saved.verify.explanation);
    }
    setStatus("Opened a shared experiment. The original video is not stored in the link.");
  }

  function share() {
    if (!params || !measured || !extraction) return;
    const saved: SavedExperiment = {
      v: 1,
      type: params.type,
      params,
      measured,
      duration: params.duration,
      scaleM,
      geminiTrack: extraction.positions,
      fusedTrack: fused,
      verify:
        verifyTrack && verifyLabel && explanation
          ? {
              errorM: 0,
              errorPct: 0,
              label: verifyLabel,
              explanation,
              track: verifyTrack,
            }
          : undefined,
    };
    const token = encodeExperiment(saved);
    const url = `${window.location.origin}/lab?e=${token}`;
    setShareUrl(url);
    void navigator.clipboard?.writeText(url);
  }

  const slider = useMemo(() => {
    if (!params) return null;
    if (params.type === "projectile") {
      return (
        <>
          <Slider label="Launch angle" value={params.angleDeg} min={10} max={80} step={1} unit="°" onChange={(angleDeg) => setParams({ ...params, angleDeg })} />
          <Slider label="Launch speed" value={params.speed} min={1} max={12} step={0.1} unit="m/s" onChange={(speed) => setParams({ ...params, speed })} />
        </>
      );
    }
    if (params.type === "ramp") {
      return (
        <>
          <Slider label="Incline angle" value={params.angleDeg} min={10} max={50} step={1} unit="°" onChange={(angleDeg) => setParams({ ...params, angleDeg })} />
          <Slider label="Friction" value={params.frictionMu} min={0} max={0.6} step={0.01} unit="" onChange={(frictionMu) => setParams({ ...params, frictionMu })} />
        </>
      );
    }
    return (
      <>
        <Slider label="Length" value={params.lengthM} min={0.2} max={1.6} step={0.01} unit="m" onChange={(lengthM) => setParams({ ...params, lengthM })} />
        <Slider label="Release angle" value={params.angleDeg} min={5} max={50} step={1} unit="°" onChange={(angleDeg) => setParams({ ...params, angleDeg })} />
      </>
    );
  }, [params]);

  return (
    <main className="lab">
      <header className="site-header" style={{ paddingLeft: 0, paddingRight: 0 }}>
        <Link className="wordmark" href="/">
          REWIND
        </Link>
        <Link className="header-link" href="/">
          Back
        </Link>
      </header>
      <div className="lab-top">
        <h1>Lab</h1>
        <p className="status">{status}</p>
      </div>

      <div className="lab-grid">
        <section className="panel stack">
          <h2>Clip</h2>
          {SAMPLES.map((sample) => (
            <Pressable key={sample.id} className="sample-btn" onClick={() => void loadSample(sample.src, sample.id)} disabled={busy}>
              {sample.label}
            </Pressable>
          ))}
          <label className="file-btn">
            Reference length
            <input
              value={referenceLength}
              onChange={(event) => setReferenceLength(event.target.value)}
              placeholder="ruler 30 cm"
            />
          </label>
          <div className="hero-actions">
            {["15 cm", "30 cm", "1 m", "none"].map((preset) => (
              <Pressable key={preset} className="file-btn" onClick={() => setReferenceLength(preset === "none" ? "none" : `ruler ${preset}`)}>
                {preset}
              </Pressable>
            ))}
          </div>
          <label className="file-btn">
            Upload a clip
            <input
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              hidden
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
          </label>
          <Pressable className="file-btn" onClick={() => void record()} disabled={busy}>
            Record
          </Pressable>
          {recording && (
            <Pressable className="file-btn" onClick={stopRecord}>
              Stop recording
            </Pressable>
          )}
          {clipUrl && <video ref={videoRef} className="preview" src={clipUrl} controls playsInline muted />}
          <Pressable className="btn" disabled={!clipBlob || busy} onClick={() => clipBlob && void analyze(clipBlob, "primary")}>
            {busy ? "Working…" : "Analyze with Gemini"}
          </Pressable>
          {sampleId && !busy && (
            <Pressable className="file-btn" disabled={!clipBlob} onClick={() => clipBlob && void analyze(clipBlob, "primary", sampleId, true)}>
              Re-run live
            </Pressable>
          )}
          {cachedNote && <p className="status">{cachedNote}</p>}
          {scaleNote && <p className="status">{scaleNote}</p>}
          {busy && (
            <p className="status">
              {modelNote} {elapsed}s elapsed. On the free tier this can take a few minutes.
            </p>
          )}
          {error && <p className="error-text">{error}</p>}
          <p className="notice" style={{ margin: 0 }}>
            Free-tier Gemini may use uploaded clips to improve Google products. Keep faces and private spaces out of the frame.
          </p>
        </section>

        <section>
          <div className="scene-wrap">
            {params ? (
              <ExperimentScene params={params} time={time} measured={fused} verified={verifyTrack ?? undefined} />
            ) : (
              <div style={{ padding: 28 }}>
                <p>The glass experiment appears here after Gemini reads a clip.</p>
              </div>
            )}
            {params && (
              <div className="hud">
                <span>{params.type}</span>
                <span>{time.toFixed(2)} s</span>
                {params.type === "projectile" && <span>lands at {landing(params).toFixed(2)} m</span>}
              </div>
            )}
          </div>

          {params && measured && (
            <div className="panel controls">
              <div className="slider-row">
                <span>Time</span>
                <input
                  type="range"
                  min={0}
                  max={duration}
                  step={0.01}
                  value={time}
                  onChange={(event) => {
                    setPlaying(false);
                    setTime(Number(event.target.value));
                  }}
                />
                <span>{time.toFixed(2)}s</span>
              </div>
              <div className="hero-actions">
                <Pressable className="btn" onClick={() => setPlaying((value) => !value)}>
                  {playing ? "Pause" : "Play"}
                </Pressable>
                <Pressable
                  className="btn btn-ghost"
                  onClick={() => {
                    setParams(measured);
                    setTime(0);
                  }}
                >
                  Reset to measured
                </Pressable>
              </div>
              {slider}
              <div className="legend">
                <span><i className="swatch" style={{ background: "#1c4f86" }} />Gravity</span>
                <span><i className="swatch" style={{ background: "#0d6e52" }} />Normal</span>
                <span><i className="swatch" style={{ background: "#d8431e" }} />Friction</span>
                <span><i className="swatch" style={{ background: "#5b3aa8" }} />Tension</span>
              </div>
              <div className="verify-box">
                <h2>Verify with a second take</h2>
                <p>Change the setup, film again, and overlay the real path on the prediction.</p>
                <label className="file-btn">
                  Upload second take
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void analyze(file, "verify");
                    }}
                  />
                </label>
                {SAMPLES.filter((sample) => sample.id === params.type).map((sample) => (
                  <Pressable
                    key={sample.verify}
                    className="sample-btn"
                    disabled={busy}
                    onClick={async () => {
                      const blob = await fetch(sample.verify).then((r) => r.blob());
                      await analyze(blob, "verify", `${sample.id}-verify`);
                    }}
                  >
                    Use the built-in second take
                  </Pressable>
                ))}
                {verifyLabel && <p><strong>{verifyLabel}</strong></p>}
                {explanation && <p>{explanation}</p>}
              </div>
              <div className="share-box">
                <Pressable className="btn btn-ghost" onClick={share}>
                  Copy share link
                </Pressable>
                {shareUrl && <p>Link copied. It reopens the numbers, not the video.</p>}
              </div>
              {extraction?.fitNotes && <p className="status">{extraction.fitNotes}</p>}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="slider-row">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
      <span>
        {value.toFixed(step < 1 ? 2 : 0)}
        {unit}
      </span>
    </label>
  );
}

async function readAnalyzeResponse(
  response: Response,
  onNote: (note: string) => void,
): Promise<{ error?: string; extraction?: Extraction; cached?: boolean }> {
  const type = response.headers.get("content-type") || "";
  if (!type.includes("ndjson") || !response.body) return readApiJson(response);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let donePayload: { error?: string; extraction?: Extraction; cached?: boolean } | null = null;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as { stage?: string; note?: string; error?: string; extraction?: Extraction; cached?: boolean };
      if (event.stage === "model" && event.note) onNote(event.note);
      if (event.stage === "done" || event.stage === "error") donePayload = event;
    }
  }
  if (!donePayload) throw new Error("The analysis ended before Gemini returned a result.");
  return donePayload;
}

async function readApiJson(response: Response): Promise<{ error?: string; extraction?: Extraction; explanation?: string; cached?: boolean }> {
  const text = await response.text();
  try {
    return JSON.parse(text) as { error?: string; extraction?: Extraction; explanation?: string; cached?: boolean };
  } catch {
    if (response.status === 504 || /timed out|timeout/i.test(text)) {
      throw new Error("The analysis took too long. Try the sample again, or use a shorter clip.");
    }
    throw new Error("The server returned an unreadable response. Try again in a moment.");
  }
}

function describe(params: SimParams): string {
  if (params.type === "projectile") return `angle ${params.angleDeg.toFixed(1)} deg, speed ${params.speed.toFixed(2)} m/s`;
  if (params.type === "ramp") return `angle ${params.angleDeg.toFixed(1)} deg, friction ${params.frictionMu.toFixed(2)}`;
  return `length ${params.lengthM.toFixed(2)} m, release ${params.angleDeg.toFixed(1)} deg`;
}

function landing(params: SimParams): number {
  const samples = simulate(params);
  return samples[samples.length - 1]?.x ?? 0;
}

export type { ExperimentType };
