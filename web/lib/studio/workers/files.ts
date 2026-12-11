import fs from "node:fs/promises";
import path from "node:path";

import { safeOutputPath } from "../paths";
import type { WorkerOutput, WorkerResult } from "./types";

export async function writeJsonOutput(dataDir: string, module: string, fileName: string, body: unknown): Promise<string> {
  const output = safeOutputPath(dataDir, module, fileName);
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(output, `${JSON.stringify(body, null, 2)}\n`, "utf8");
  return output;
}

export function dryResult(summary: string, logs: string[], outputPath: string, extra: Partial<WorkerResult> = {}): WorkerResult {
  const output: WorkerOutput = { path: outputPath, kind: "manifest", label: path.basename(outputPath) };
  return {
    ok: true,
    summary,
    logs,
    outputs: [output],
    simulated: true,
    ...extra,
  };
}

export function readImageSize(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length >= 24 && buffer[0] === 0x89 && buffer.toString("ascii", 1, 4) === "PNG") {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.length >= 10 && buffer.toString("ascii", 0, 6) === "GIF87a" || (buffer.length >= 10 && buffer.toString("ascii", 0, 6) === "GIF89a")) {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  }
  if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) break;
      const marker = buffer[offset + 1];
      const size = buffer.readUInt16BE(offset + 2);
      if (marker >= 0xc0 && marker <= 0xc3) {
        return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
      }
      if (size < 2) break;
      offset += 2 + size;
    }
  }
  return null;
}
