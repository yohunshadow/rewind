import type { SavedExperiment } from "./types";

export function encodeExperiment(experiment: SavedExperiment): string {
  const json = JSON.stringify(experiment);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function decodeExperiment(token: string): SavedExperiment | null {
  try {
    const padded = token.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const data = JSON.parse(json) as SavedExperiment;
    if (data?.v !== 1 || !data.params || !data.type) return null;
    return data;
  } catch {
    return null;
  }
}
