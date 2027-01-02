const notes = new Map<string, string>();

export function setProgress(id: string, note: string) {
  notes.set(id, note);
}

export function getProgress(id: string): string | undefined {
  return notes.get(id);
}

export function clearProgress(id: string) {
  notes.delete(id);
}

export function modelNote(event: { model: string; fallback: boolean; primary?: string }): string {
  if (!event.fallback) return `Reading the clip with ${label(event.model)}…`;
  return `${label(event.primary || "gemini-helium")} busy, using ${label(event.model)} backup`;
}

function label(model: string): string {
  if (model.includes("helium")) return "Gemini Helium";
  if (model.includes("hydrogen")) return "Hydrogen";
  return model;
}
