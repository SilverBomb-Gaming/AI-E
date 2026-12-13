import type { ShotPlan, StandinActor, Vec3 } from "./schema";

export type StandinArg = number | string | Vec3;

export type StandinCall = {
  name: string;
  args: StandinArg[];
};

export type ScriptParse = { ok: true; calls: StandinCall[] } | { ok: false; errors: string[] };

const BANNED = [
  /\bopen\s*\(/,
  /\bexec\s*\(/,
  /\beval\s*\(/,
  /\bcompile\s*\(/,
  /\b__import__\s*\(/,
  /\bgetattr\s*\(/,
  /\b(os|sys|subprocess|socket|urllib|requests|pathlib|shutil|bpy|http|ctypes|pickle)\b/,
  /__/,
  /:\/\//,
  /[A-Za-z]:[\\/]/,
  /\.\./,
];

export function callsFromPlan(plan: ShotPlan): StandinCall[] {
  const calls: StandinCall[] = [
    { name: "seed", args: [plan.seed] },
    { name: "stage", args: [plan.ground.size[0], plan.ground.size[1], plan.ground.color] },
  ];
  for (const actor of plan.actors) calls.push(actorCall(actor));
  for (const key of plan.keys) calls.push({ name: "move", args: [key.actor, key.frame, key.position] });
  calls.push({
    name: "camera",
    args: [plan.camera.mode, plan.camera.target, plan.camera.radius, plan.camera.height, plan.camera.startFrame, plan.camera.endFrame, plan.camera.degrees],
  });
  calls.push({
    name: "shot",
    args: [plan.fps, plan.frameStart, plan.frameEnd, plan.width, plan.height, plan.engine],
  });
  calls.push({ name: "render", args: ["preview.mp4"] });
  return calls;
}

export function emitScene(calls: StandinCall[]): string {
  return ["import standin_lib as s", ...calls.map(emitCall), ""].join("\n");
}

export function emitCall(call: StandinCall): string {
  return `s.${call.name}(${call.args.map(formatLiteral).join(", ")})`;
}

export function parseComposition(source: string): ScriptParse {
  const text = stripFence(source).replace(/^\uFEFF/, "");
  if (BANNED.some((pattern) => pattern.test(text))) {
    return { ok: false, errors: ["The script may only call stand-in helpers. File, network, and Blender API access are not allowed."] };
  }
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0 && !line.startsWith("#"));
  if (lines.length === 0 || lines[0] !== "import standin_lib as s") {
    return { ok: false, errors: ["The first line must be: import standin_lib as s"] };
  }
  const calls: StandinCall[] = [];
  const errors: string[] = [];
  for (let index = 1; index < lines.length; index += 1) {
    const parsed = parseLine(lines[index]);
    if (!parsed.ok) errors.push(`line ${index + 1}: ${parsed.error}`);
    else calls.push(parsed.call);
  }
  if (errors.length > 0) return { ok: false, errors };
  if (calls.length === 0) return { ok: false, errors: ["The script has no helper calls."] };
  return { ok: true, calls };
}

export function callsMatch(actual: StandinCall[], expected: StandinCall[]): string | null {
  if (actual.length !== expected.length) {
    return `expected ${expected.length} helper calls and received ${actual.length}`;
  }
  for (let index = 0; index < actual.length; index += 1) {
    if (actual[index].name !== expected[index].name || !argsMatch(actual[index].args, expected[index].args)) {
      return `call ${index + 1} must be ${emitCall(expected[index])}`;
    }
  }
  return null;
}

function actorCall(actor: StandinActor): StandinCall {
  if (actor.kind === "character") {
    return { name: "character", args: [actor.id, actor.color, actor.position, actor.scale] };
  }
  return { name: "prop", args: [actor.id, actor.kind, actor.color, actor.position, actor.scale] };
}

function stripFence(source: string): string {
  const trimmed = source.trim();
  const fenced = trimmed.match(/^```(?:python|json)?\s*([\s\S]*?)```$/);
  return (fenced ? fenced[1] : trimmed).trim();
}

function parseLine(line: string): { ok: true; call: StandinCall } | { ok: false; error: string } {
  const match = line.match(/^s\.([a-z]+)\((.*)\)\s*(?:#.*)?$/);
  if (!match) return { ok: false, error: "expected one s.name(...) call" };
  const name = match[1];
  const parsed = parseArgs(match[2]);
  if (!parsed.ok) return parsed;
  const signature = checkSignature(name, parsed.args);
  if (signature) return { ok: false, error: signature };
  return { ok: true, call: { name, args: parsed.args } };
}

function parseArgs(source: string): { ok: true; args: StandinArg[] } | { ok: false; error: string } {
  const args: StandinArg[] = [];
  let index = 0;
  const skip = () => {
    while (index < source.length && /\s/.test(source[index])) index += 1;
  };
  skip();
  if (index >= source.length) return { ok: true, args };
  while (index < source.length) {
    const one = parseArg(source, index);
    if (!one.ok) return one;
    args.push(one.value);
    index = one.index;
    skip();
    if (index >= source.length) break;
    if (source[index] !== ",") return { ok: false, error: "arguments must be separated by commas" };
    index += 1;
    skip();
    if (index >= source.length) return { ok: false, error: "trailing comma" };
  }
  return { ok: true, args };
}

function parseArg(source: string, index: number): { ok: true; value: StandinArg; index: number } | { ok: false; error: string } {
  const char = source[index];
  if (char === '"') return parseString(source, index);
  if (char === "(") return parseVec(source, index);
  if (char === "-" || (char >= "0" && char <= "9") || char === ".") return parseNumber(source, index);
  return { ok: false, error: "arguments must be numbers, strings, or number triples" };
}

function parseNumber(source: string, start: number): { ok: true; value: number; index: number } | { ok: false; error: string } {
  const match = /^-?(?:\d+\.\d+|\d+\.|\.\d+|\d+)/.exec(source.slice(start));
  if (!match) return { ok: false, error: "invalid number" };
  const value = Number(match[0]);
  if (!Number.isFinite(value)) return { ok: false, error: "invalid number" };
  return { ok: true, value, index: start + match[0].length };
}

function parseString(source: string, start: number): { ok: true; value: string; index: number } | { ok: false; error: string } {
  let index = start + 1;
  let value = "";
  while (index < source.length) {
    const char = source[index];
    if (char === '"') return { ok: true, value, index: index + 1 };
    if (char === "\\") {
      const next = source[index + 1];
      if (next !== '"' && next !== "\\") return { ok: false, error: "unsupported string escape" };
      value += next;
      index += 2;
      continue;
    }
    if (char < " " || char > "~") return { ok: false, error: "strings must stay on one line" };
    value += char;
    index += 1;
  }
  return { ok: false, error: "unterminated string" };
}

function parseVec(source: string, start: number): { ok: true; value: Vec3; index: number } | { ok: false; error: string } {
  let index = start + 1;
  const parts: number[] = [];
  while (parts.length < 3) {
    while (index < source.length && /\s/.test(source[index])) index += 1;
    const number = parseNumber(source, index);
    if (!number.ok) return { ok: false, error: "a triple contains three numbers" };
    parts.push(number.value);
    index = number.index;
    while (index < source.length && /\s/.test(source[index])) index += 1;
    if (parts.length < 3) {
      if (source[index] !== ",") return { ok: false, error: "a triple contains three numbers" };
      index += 1;
    }
  }
  while (index < source.length && /\s/.test(source[index])) index += 1;
  if (source[index] !== ")") return { ok: false, error: "a triple must close with )" };
  return { ok: true, value: [parts[0], parts[1], parts[2]], index: index + 1 };
}

function checkSignature(name: string, args: StandinArg[]): string | null {
  if (name === "seed") return args.length === 1 && typeof args[0] === "number" && Number.isInteger(args[0]) ? null : "seed takes one integer";
  if (name === "stage") return args.length === 3 && num(args[0]) && num(args[1]) && isVec(args[2]) ? null : "stage takes length, width, and a color triple";
  if (name === "character") return args.length === 4 && id(args[0]) && isVec(args[1]) && isVec(args[2]) && num(args[3]) ? null : "character takes id, color, position, and scale";
  if (name === "prop") {
    return args.length === 5 && id(args[0]) && kind(args[1]) && isVec(args[2]) && isVec(args[3]) && num(args[4])
      ? null
      : "prop takes id, kind, color, position, and scale";
  }
  if (name === "move") return args.length === 3 && id(args[0]) && typeof args[1] === "number" && Number.isInteger(args[1]) && isVec(args[2]) ? null : "move takes id, frame, and position";
  if (name === "camera") {
    const mode = args[0] === "orbit" || args[0] === "static";
    return args.length === 7 && mode && id(args[1]) && num(args[2]) && num(args[3]) && integerArg(args[4]) && integerArg(args[5]) && num(args[6])
      ? null
      : "camera takes mode, target, radius, height, start, end, and degrees";
  }
  if (name === "shot") {
    const engine = args[5] === "workbench" || args[5] === "eevee" || args[5] === "cycles";
    return args.length === 6 && [0, 1, 2, 3, 4].every((index) => integerArg(args[index])) && engine
      ? null
      : "shot takes fps, start, end, width, height, and engine";
  }
  if (name === "render") return args.length === 1 && args[0] === "preview.mp4" ? null : 'render only accepts "preview.mp4"';
  return `${name} is not a stand-in helper`;
}

function num(value: StandinArg | undefined): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

function integerArg(value: StandinArg | undefined): boolean {
  return typeof value === "number" && Number.isInteger(value);
}

function id(value: StandinArg | undefined): boolean {
  return typeof value === "string" && /^[a-z][a-z0-9_]{0,23}$/.test(value);
}

function kind(value: StandinArg | undefined): boolean {
  return value === "ball" || value === "box" || value === "cylinder" || value === "cone";
}

function isVec(value: StandinArg | undefined): value is Vec3 {
  return Array.isArray(value) && value.length === 3 && value.every((part) => typeof part === "number" && Number.isFinite(part));
}

function argsMatch(actual: StandinArg[], expected: StandinArg[]): boolean {
  if (actual.length !== expected.length) return false;
  return actual.every((value, index) => argMatch(value, expected[index]));
}

function argMatch(actual: StandinArg, expected: StandinArg): boolean {
  if (typeof actual === "number" && typeof expected === "number") return Math.abs(actual - expected) <= 1e-4;
  if (typeof actual === "string" || typeof expected === "string") return actual === expected;
  if (Array.isArray(actual) && Array.isArray(expected)) return actual.every((part, index) => Math.abs(part - expected[index]) <= 1e-4);
  return false;
}

function formatLiteral(value: StandinArg): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "0";
    if (Number.isInteger(value)) return String(value);
    return String(Math.round(value * 1e6) / 1e6);
  }
  return `(${value.map((part) => formatLiteral(part)).join(", ")})`;
}
