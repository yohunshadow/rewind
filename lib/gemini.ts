import type { Extraction, ExperimentType } from "./types";
import {
  GeminiConfigError,
  explainDifference as explainDifferenceJs,
  extractExperiment as extractExperimentJs,
  geminiModel as geminiModelJs,
  publicGeminiError as publicGeminiErrorJs,
} from "./extract.mjs";

export { GeminiConfigError };

export function geminiModel(): string {
  return geminiModelJs();
}

export async function extractExperiment(
  bytes: Buffer,
  mimeType: string,
  onProgress?: (event: { model: string; fallback: boolean; primary?: string }) => void,
  referenceLength?: string,
): Promise<Extraction> {
  return extractExperimentJs(bytes, mimeType, onProgress, referenceLength) as Promise<Extraction>;
}

export async function explainDifference(input: {
  type: ExperimentType;
  predicted: string;
  measured: string;
  errorLabel: string;
}): Promise<string> {
  return explainDifferenceJs(input);
}

export function publicGeminiError(error: unknown): { status: number; message: string } {
  return publicGeminiErrorJs(error);
}
