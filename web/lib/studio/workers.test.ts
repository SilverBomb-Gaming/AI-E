import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { isInsideDir, safeOutputPath } from "./paths";
import { imageWorker } from "./workers/image";
import { musicWorker } from "./workers/music";
import { threeDWorker } from "./workers/threed";
import type { WorkerContext } from "./workers/types";
import { videoWorker } from "./workers/video";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const FAKE_TOOL = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const bin = path.basename(process.argv[1]).toLowerCase();
if (args[0] === "-version" || args[0] === "--version") {
  console.log(bin.includes("blender") ? "Blender 4.2.0" : "ffmpeg version 6.0-test");
  process.exit(0);
}
if (args.includes("-of")) {
  console.log(JSON.stringify({ streams: [{ codec_type: "video", width: 320, height: 240 }], format: { duration: "1.5" } }));
  process.exit(0);
}
for (const arg of args) {
  if (arg.includes(\`\${path.sep}outputs\${path.sep}\`) || arg.includes("/outputs/")) {
    fs.mkdirSync(path.dirname(arg), { recursive: true });
    fs.writeFileSync(arg, "preview");
  }
}
process.exit(0);
`;

async function tempDir(t: { after: (fn: () => unknown) => void }): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "aie-workers-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function context(dir: string, extra: Partial<WorkerContext> = {}): WorkerContext {
  return {
    dataDir: dir,
    demo: false,
    log: () => undefined,
    ...extra,
  };
}

test("reports ffmpeg and blender missing without touching a source file", async (t) => {
  const dir = await tempDir(t);
  const source = path.join(dir, "clip.mov");
  await writeFile(source, "original-video");
  const missing = path.join(dir, "missing-bin");
  const video = await videoWorker.checkAvailability(context(dir, { ffmpegPath: missing }));
  assert.equal(video.available, false);
  assert.match(video.detail, /ffmpeg not detected/);
  assert.match(video.detail, /does not bundle ffmpeg/);

  const result = await videoWorker.execute(
    { id: "job-video", botId: "video", module: "video", title: "Video pass", inputPath: source },
    context(dir, { ffmpegPath: missing }),
  );
  assert.equal(result.simulated, true);
  assert.match(result.summary, /ffmpeg not detected/);
  assert.equal(await readFile(source, "utf8"), "original-video");

  const blender = await threeDWorker.checkAvailability(context(dir, { blenderPath: missing }));
  assert.equal(blender.available, false);
  assert.match(blender.detail, /blender not detected/);
  assert.match(blender.detail, /does not bundle Blender/);

  const music = await musicWorker.checkAvailability(context(dir, { ffmpegPath: missing }));
  assert.equal(music.available, false);
  assert.match(music.detail, /ffmpeg not detected/);
});

test("image preview copy leaves the original bytes untouched", async (t) => {
  const dir = await tempDir(t);
  const inbox = path.join(dir, "inbox", "image");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(inbox, { recursive: true });
  const source = path.join(inbox, "shot.png");
  await writeFile(source, PNG);
  const result = await imageWorker.execute(
    { id: "job-image", botId: "image", module: "image", title: "Image pass", inputPath: source, watchFolderPath: inbox },
    context(dir),
  );
  assert.equal(result.ok, true);
  assert.equal(result.resolution, "1×1");
  assert.equal(result.outputs.length, 1);
  assert.deepEqual(await readFile(source), PNG);
  const preview = await readFile(result.outputs[0].path);
  assert.deepEqual(preview, PNG);
  assert.notEqual(path.resolve(result.outputs[0].path), path.resolve(source));
});

test("rejects output paths that escape the studio data directory", async (t) => {
  const dir = await tempDir(t);
  assert.throws(() => safeOutputPath(dir, "image", ".."), /unsafe output path/);
  const output = safeOutputPath(dir, "image", "../secret.txt");
  assert.equal(isInsideDir(path.join(dir, "outputs", "image"), output), true);
  assert.equal(path.basename(output), "secret.txt");
  const inbox = path.join(dir, "inbox");
  const outside = path.join(dir, "outside.png");
  await writeFile(outside, PNG);
  await assert.rejects(
    () =>
      imageWorker.execute(
        { id: "job-escape", botId: "image", module: "image", title: "Escape", inputPath: outside, watchFolderPath: inbox },
        context(dir),
      ),
    /outside the allowed watch folder/,
  );
  assert.deepEqual(await readFile(outside), PNG);
});

test("uses a detected ffmpeg binary for a bounded preview and leaves the source alone", async (t) => {
  const dir = await tempDir(t);
  const binDir = path.join(dir, "bin");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(binDir, { recursive: true });
  const ffmpeg = path.join(binDir, "ffmpeg");
  const ffprobe = path.join(binDir, "ffprobe");
  const blender = path.join(binDir, "blender");
  await writeFile(ffmpeg, FAKE_TOOL);
  await writeFile(ffprobe, FAKE_TOOL);
  await writeFile(blender, FAKE_TOOL);
  await chmod(ffmpeg, 0o755);
  await chmod(ffprobe, 0o755);
  await chmod(blender, 0o755);

  const detected = await videoWorker.checkAvailability(context(dir, { ffmpegPath: ffmpeg, ffprobePath: ffprobe }));
  assert.equal(detected.available, true);
  assert.match(detected.detail, /ffmpeg version 6\.0-test/);

  const blenderStatus = await threeDWorker.checkAvailability(context(dir, { blenderPath: blender }));
  assert.equal(blenderStatus.available, true);
  assert.match(blenderStatus.detail, /Blender 4\.2\.0/);

  const inbox = path.join(dir, "inbox", "video");
  await mkdir(inbox, { recursive: true });
  const source = path.join(inbox, "clip.mov");
  await writeFile(source, "source-bytes");
  const result = await videoWorker.execute(
    { id: "job-real", botId: "video", module: "video", title: "Video pass", inputPath: source, watchFolderPath: inbox },
    context(dir, { ffmpegPath: ffmpeg, ffprobePath: ffprobe }),
  );
  assert.equal(result.ok, true);
  assert.equal(result.simulated, false);
  assert.equal(result.resolution, "320×240");
  assert.equal(await readFile(source, "utf8"), "source-bytes");
  assert.ok(result.outputs.some((output) => output.kind === "preview"));
  const preview = result.outputs.find((output) => output.kind === "preview");
  assert.equal(await readFile(preview!.path, "utf8"), "preview");
});
