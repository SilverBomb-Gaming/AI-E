import { clampText, makeId, overlapScore, tokenize } from "./text";

export type MemoryNote = {
  id: string;
  project: string;
  agent: string;
  text: string;
  kind: "note" | "summary";
  forgotten: boolean;
  createdAt: number;
};

export type MemoryState = {
  notes: MemoryNote[];
};

export type MemoryWriteInput = {
  project: string;
  agent?: string;
  text: string;
};

const NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,47}$/;
const KEEP_VERBATIM = 2;

export function emptyMemory(): MemoryState {
  return { notes: [] };
}

export function normalizeNamespace(value: string, fallback: string): string {
  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return fallback;
  }
  if (!NAME_PATTERN.test(normalized)) {
    throw new Error("Use lowercase letters, digits, dots, underscores, or hyphens for project and agent names.");
  }
  return normalized;
}

export function writeNote(state: MemoryState, input: MemoryWriteInput, now = Date.now()): { state: MemoryState; note: MemoryNote } {
  const text = input.text.trim();
  if (text.length < 3) {
    throw new Error("Write a note with at least a few characters.");
  }
  if (text.length > 2000) {
    throw new Error("Keep each note under 2000 characters.");
  }

  const note: MemoryNote = {
    id: makeId("mem"),
    project: normalizeNamespace(input.project, "demo"),
    agent: normalizeNamespace(input.agent ?? "", "shared"),
    text,
    kind: "note",
    forgotten: false,
    createdAt: now,
  };

  return {
    note,
    state: { notes: [...state.notes, note] },
  };
}

export function searchNotes(
  state: MemoryState,
  input: { project: string; agent?: string; query: string },
): MemoryNote[] {
  const project = normalizeNamespace(input.project, "demo");
  const agent = input.agent?.trim() ? normalizeNamespace(input.agent, "shared") : "";
  const query = input.query.trim();

  return state.notes
    .filter((note) => !note.forgotten && note.project === project)
    .filter((note) => (agent ? note.agent === agent : true))
    .map((note) => ({
      note,
      score: query ? overlapScore(query, `${note.agent} ${note.text}`) : 1,
    }))
    .filter((entry) => (query ? entry.score > 0 : true))
    .sort((left, right) => right.score - left.score || right.note.createdAt - left.note.createdAt)
    .map((entry) => entry.note);
}

export function forgetNote(state: MemoryState, input: { project: string; id: string }): MemoryState {
  const project = normalizeNamespace(input.project, "demo");
  let found = false;
  const notes = state.notes.map((note) => {
    if (note.project === project && note.id === input.id && !note.forgotten) {
      found = true;
      return { ...note, forgotten: true };
    }
    return note;
  });
  if (!found) {
    throw new Error("That note is not in this project, or it was already forgotten.");
  }
  return { notes };
}

export function compactNotes(
  state: MemoryState,
  input: { project: string; agent?: string },
  now = Date.now(),
): { state: MemoryState; summary: MemoryNote | null } {
  const project = normalizeNamespace(input.project, "demo");
  const agent = normalizeNamespace(input.agent ?? "", "shared");
  const visible = state.notes
    .filter((note) => !note.forgotten && note.project === project && note.agent === agent && note.kind === "note")
    .sort((left, right) => left.createdAt - right.createdAt);

  if (visible.length <= KEEP_VERBATIM) {
    return { state, summary: null };
  }

  const folded = visible.slice(0, -KEEP_VERBATIM);
  const digest = folded
    .map((note) => clampText(note.text.replace(/\s+/g, " "), 140))
    .join(" | ");
  const summary: MemoryNote = {
    id: makeId("sum"),
    project,
    agent,
    text: `Extractive digest of ${folded.length} older notes: ${digest}`,
    kind: "summary",
    forgotten: false,
    createdAt: now,
  };

  const foldedIds = new Set(folded.map((note) => note.id));
  return {
    summary,
    state: {
      notes: [
        ...state.notes.map((note) => (foldedIds.has(note.id) ? { ...note, forgotten: true } : note)),
        summary,
      ],
    },
  };
}

export function visibleNotes(state: MemoryState, project: string): MemoryNote[] {
  const namespace = normalizeNamespace(project, "demo");
  return state.notes
    .filter((note) => !note.forgotten && note.project === namespace)
    .sort((left, right) => right.createdAt - left.createdAt);
}

export function noteMentions(note: MemoryNote, query: string): boolean {
  const tokens = tokenize(query);
  if (tokens.length === 0) {
    return true;
  }
  const haystack = new Set(tokenize(note.text));
  return tokens.some((token) => haystack.has(token));
}
