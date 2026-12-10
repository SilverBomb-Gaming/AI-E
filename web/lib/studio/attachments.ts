export function attachmentLabel(name: string): string {
  const trimmed = name.trim();
  const base = trimmed.split(/[/\\]/).filter(Boolean).pop() ?? "screenshot";
  return base.slice(0, 80);
}

export function validateAttachment(file: { name: string; size: number; type: string }): string | null {
  if (!file.type.startsWith("image/")) return "Attach an image screenshot.";
  if (file.size > 2 * 1024 * 1024) return "Screenshots stay under 2 MB on this local studio.";
  if (!attachmentLabel(file.name)) return "That file needs a name.";
  return null;
}
