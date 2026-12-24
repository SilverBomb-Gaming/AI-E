export const STANDIN_DEFAULT_SEED = 1729;
export const STANDIN_MAX_ATTEMPTS = 3;
export const STANDIN_MAX_SPAN = 96;

const ID = /^[a-z][a-z0-9_]{0,23}$/;
const ENGINES = ["workbench", "eevee", "cycles"] as const;
const KINDS = ["character", "ball", "box", "cylinder", "cone"] as const;
const MODES = ["orbit", "static"] as const;

export type StandinEngine = (typeof ENGINES)[number];
export type StandinKind = (typeof KINDS)[number];
export type StandinCameraMode = (typeof MODES)[number];
export type Vec3 = [number, number, number];

export type StandinActor = {
  id: string;
  kind: StandinKind;
  color: Vec3;
  position: Vec3;
  scale: number;
};

export type StandinKey = {
  actor: string;
  frame: number;
  position: Vec3;
};

export type StandinCamera = {
  mode: StandinCameraMode;
  target: string;
  radius: number;
  height: number;
  startFrame: number;
  endFrame: number;
  degrees: number;
};

export type ShotPlan = {
  title: string;
  seed: number;
  fps: number;
  frameStart: number;
  frameEnd: number;
  width: number;
  height: number;
  engine: StandinEngine;
  ground: { size: [number, number]; color: Vec3 };
  actors: StandinActor[];
  keys: StandinKey[];
  camera: StandinCamera;
};

export type PlanValidation = { ok: true; plan: ShotPlan } | { ok: false; errors: string[] };

export function validateShotPlan(value: unknown): PlanValidation {
  const errors: string[] = [];
  const source = asRecord(value, "plan", errors);
  if (!source) return { ok: false, errors };
  rejectUnknown(source, ["title", "seed", "fps", "frameStart", "frameEnd", "width", "height", "engine", "ground", "actors", "keys", "camera"], "plan", errors);

  const title = typeof source.title === "string" ? source.title.replace(/\s+/g, " ").trim() : "";
  if (!title || title.length > 80 || /[^\x20-\x7e]/.test(title)) errors.push("title must be 1-80 printable characters");

  const seed = integer(source.seed, 0, 2147483647);
  if (seed === null) errors.push("seed must be an integer from 0 to 2147483647");

  const fps = integer(source.fps, 1, 30);
  if (fps === null) errors.push("fps must be an integer from 1 to 30");

  const frameStart = integer(source.frameStart, 1, 240);
  const frameEnd = integer(source.frameEnd, 1, 240);
  if (frameStart === null) errors.push("frameStart must be an integer from 1 to 240");
  if (frameEnd === null) errors.push("frameEnd must be an integer from 1 to 240");
  if (frameStart !== null && frameEnd !== null && (frameEnd <= frameStart || frameEnd - frameStart > STANDIN_MAX_SPAN)) {
    errors.push(`frameEnd must be after frameStart by at most ${STANDIN_MAX_SPAN} frames`);
  }

  const width = evenInteger(source.width, 160, 960);
  const height = evenInteger(source.height, 90, 540);
  if (width === null) errors.push("width must be an even integer from 160 to 960");
  if (height === null) errors.push("height must be an even integer from 90 to 540");

  const engine = enumValue(source.engine, ENGINES);
  if (!engine) errors.push('engine must be "workbench", "eevee", or "cycles"');

  const ground = readGround(source.ground, errors);
  const actors = readActors(source.actors, errors);
  const keys = readKeys(source.keys, actors, frameStart, frameEnd, errors);
  const camera = readCamera(source.camera, actors, frameStart, frameEnd, errors);

  if (errors.length > 0 || seed === null || fps === null || frameStart === null || frameEnd === null || width === null || height === null || !engine || !ground || !actors || !keys || !camera) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    plan: {
      title,
      seed,
      fps,
      frameStart,
      frameEnd,
      width,
      height,
      engine,
      ground,
      actors,
      keys,
      camera,
    },
  };
}

function readGround(value: unknown, errors: string[]): ShotPlan["ground"] | null {
  const source = asRecord(value, "ground", errors);
  if (!source) return null;
  rejectUnknown(source, ["size", "color"], "ground", errors);
  const size = pair(source.size, 2, 40, "ground.size", errors);
  const color = colorOf(source.color, "ground.color", errors);
  if (!size || !color) return null;
  return { size, color };
}

function readActors(value: unknown, errors: string[]): StandinActor[] | null {
  if (!Array.isArray(value)) {
    errors.push("actors must be an array");
    return null;
  }
  if (value.length < 1 || value.length > 8) errors.push("actors must contain 1 to 8 entries");
  const actors: StandinActor[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < value.length; index += 1) {
    const source = asRecord(value[index], `actors[${index}]`, errors);
    if (!source) continue;
    rejectUnknown(source, ["id", "kind", "color", "position", "scale"], `actors[${index}]`, errors);
    const id = typeof source.id === "string" ? source.id.trim().toLowerCase() : "";
    if (!ID.test(id) || id.endsWith("_head")) errors.push(`actors[${index}].id must be a short lowercase name and must not end in _head`);
    if (seen.has(id)) errors.push(`actors[${index}].id is duplicated`);
    seen.add(id);
    const kind = enumValue(source.kind, KINDS);
    if (!kind) errors.push(`actors[${index}].kind must be character, ball, box, cylinder, or cone`);
    const color = colorOf(source.color, `actors[${index}].color`, errors);
    const position = vec3(source.position, -40, 40, `actors[${index}].position`, errors);
    const scale = numberIn(source.scale, 0.05, 8);
    if (scale === null) errors.push(`actors[${index}].scale must be a number from 0.05 to 8`);
    if (!kind || !color || !position || scale === null || !ID.test(id)) continue;
    actors.push({ id, kind, color, position, scale });
  }
  return actors.length === value.length ? actors : null;
}

function readKeys(value: unknown, actors: StandinActor[] | null, frameStart: number | null, frameEnd: number | null, errors: string[]): StandinKey[] | null {
  if (!Array.isArray(value)) {
    errors.push("keys must be an array");
    return null;
  }
  if (value.length > 24) errors.push("keys must contain at most 24 entries");
  const ids = new Set((actors ?? []).map((actor) => actor.id));
  const seen = new Set<string>();
  const keys: StandinKey[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const source = asRecord(value[index], `keys[${index}]`, errors);
    if (!source) continue;
    rejectUnknown(source, ["actor", "frame", "position"], `keys[${index}]`, errors);
    const actor = typeof source.actor === "string" ? source.actor.trim().toLowerCase() : "";
    if (!ids.has(actor)) errors.push(`keys[${index}].actor must name an actor`);
    const frame = integer(source.frame, 1, 240);
    if (frame === null) errors.push(`keys[${index}].frame must be an integer`);
    if (frame !== null && frameStart !== null && frameEnd !== null && (frame < frameStart || frame > frameEnd)) {
      errors.push(`keys[${index}].frame must lie between frameStart and frameEnd`);
    }
    const stamp = `${actor}:${frame ?? "x"}`;
    if (actor && frame !== null && seen.has(stamp)) errors.push(`keys[${index}] repeats a frame for ${actor}`);
    if (actor && frame !== null) seen.add(stamp);
    const position = vec3(source.position, -40, 40, `keys[${index}].position`, errors);
    if (!position || frame === null || !ids.has(actor)) continue;
    keys.push({ actor, frame, position });
  }
  return keys.length === value.length && value.length <= 24 ? keys : null;
}

function readCamera(value: unknown, actors: StandinActor[] | null, frameStart: number | null, frameEnd: number | null, errors: string[]): StandinCamera | null {
  const source = asRecord(value, "camera", errors);
  if (!source) return null;
  rejectUnknown(source, ["mode", "target", "radius", "height", "startFrame", "endFrame", "degrees"], "camera", errors);
  const mode = enumValue(source.mode, MODES);
  if (!mode) errors.push('camera.mode must be "orbit" or "static"');
  const target = typeof source.target === "string" ? source.target.trim().toLowerCase() : "";
  const ids = new Set((actors ?? []).map((actor) => actor.id));
  if (!ids.has(target)) errors.push("camera.target must name an actor");
  const radius = numberIn(source.radius, 0.5, 40);
  const height = numberIn(source.height, 0.1, 20);
  if (radius === null) errors.push("camera.radius must be a number from 0.5 to 40");
  if (height === null) errors.push("camera.height must be a number from 0.1 to 20");
  const startFrame = integer(source.startFrame, 1, 240);
  const endFrame = integer(source.endFrame, 1, 240);
  if (startFrame === null || endFrame === null) errors.push("camera frames must be integers");
  if (startFrame !== null && endFrame !== null && frameStart !== null && frameEnd !== null && (startFrame !== frameStart || endFrame !== frameEnd)) {
    errors.push("camera frames must match frameStart and frameEnd");
  }
  const degrees = numberIn(source.degrees, -360, 360);
  if (degrees === null) errors.push("camera.degrees must be a number from -360 to 360");
  if (mode === "static" && degrees !== null && degrees !== 0) errors.push("a static camera uses degrees 0");
  if (mode === "orbit" && degrees === 0) errors.push("an orbit camera needs a non-zero degrees value; negative orbits left");
  if (!mode || !ids.has(target) || radius === null || height === null || startFrame === null || endFrame === null || degrees === null) return null;
  return { mode, target, radius, height, startFrame, endFrame, degrees };
}

function asRecord(value: unknown, label: string, errors: string[]): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    errors.push(`${label} must be an object`);
    return null;
  }
  return value as Record<string, unknown>;
}

function rejectUnknown(source: Record<string, unknown>, allowed: string[], label: string, errors: string[]): void {
  for (const key of Object.keys(source)) {
    if (!allowed.includes(key)) errors.push(`${label}.${key} is not part of the shot plan`);
  }
}

function enumValue<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return allowed.find((item) => item === normalized) ?? null;
}

function integer(value: unknown, min: number, max: number): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && /^-?\d+$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
  if (!Number.isInteger(number) || number < min || number > max) return null;
  return number;
}

function evenInteger(value: unknown, min: number, max: number): number | null {
  const number = integer(value, min, max);
  if (number === null || number % 2 !== 0) return null;
  return number;
}

function numberIn(value: unknown, min: number, max: number): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
  if (!Number.isFinite(number) || number < min || number > max) return null;
  return number;
}

function pair(value: unknown, min: number, max: number, label: string, errors: string[]): [number, number] | null {
  if (!Array.isArray(value) || value.length !== 2) {
    errors.push(`${label} must be a pair of numbers`);
    return null;
  }
  const a = numberIn(value[0], min, max);
  const b = numberIn(value[1], min, max);
  if (a === null || b === null) {
    errors.push(`${label} values must be numbers from ${min} to ${max}`);
    return null;
  }
  return [a, b];
}

function vec3(value: unknown, min: number, max: number, label: string, errors: string[]): Vec3 | null {
  if (!Array.isArray(value) || value.length !== 3) {
    errors.push(`${label} must be an x, y, z array`);
    return null;
  }
  const parts = value.map((part) => numberIn(part, min, max));
  if (parts.some((part) => part === null)) {
    errors.push(`${label} values must be numbers from ${min} to ${max}`);
    return null;
  }
  return [parts[0] as number, parts[1] as number, parts[2] as number];
}

function colorOf(value: unknown, label: string, errors: string[]): Vec3 | null {
  return vec3(value, 0, 1, label, errors);
}
