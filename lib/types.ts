export type ExperimentType = "projectile" | "ramp" | "pendulum";

export type TrackPoint = {
  t: number;
  x: number;
  y: number;
};

export type ScaleCue = {
  cue: string;
  metersPerNormX: number | null;
  notes: string;
};

export type ExtractedEvent = {
  name: string;
  t: number;
};

export type GeminiParameters = {
  angleDeg: number | null;
  initialSpeed: number | null;
  frictionMu: number | null;
  damping: number | null;
  lengthM: number | null;
  periodS: number | null;
};

export type Extraction = {
  usable: boolean;
  retakeHint: string | null;
  type: ExperimentType | "unknown";
  confidence: number;
  scale: ScaleCue;
  events: ExtractedEvent[];
  positions: TrackPoint[];
  parameters: GeminiParameters;
  model: string;
  fitNotes: string | null;
};

export type SimParams = {
  type: ExperimentType;
  angleDeg: number;
  speed: number;
  frictionMu: number;
  damping: number;
  lengthM: number;
  duration: number;
  g: number;
};

export type ForceSample = {
  name: "gravity" | "normal" | "friction" | "tension";
  fx: number;
  fy: number;
};

export type SimSample = {
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  forces: ForceSample[];
};

export type SavedExperiment = {
  v: 1;
  type: ExperimentType;
  params: SimParams;
  measured: SimParams;
  duration: number;
  scaleM: number;
  geminiTrack: TrackPoint[];
  fusedTrack: { t: number; x: number; y: number }[];
  verify?: {
    errorM: number;
    errorPct: number;
    label: string;
    explanation: string;
    track: { t: number; x: number; y: number }[];
  };
};
