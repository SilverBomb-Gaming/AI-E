import path from "node:path";

import { writeJsonOutput } from "./files";
import type { StudioWorkerAdapter, WorkerContext, WorkerJob, WorkerResult } from "./types";

function noteWorker(id: string, module: "research" | "custom", label: string, summary: string): StudioWorkerAdapter {
  return {
    id,
    module,
    label,
    async checkAvailability() {
      return { available: true, detail: summary };
    },
    async execute(job: WorkerJob, context: WorkerContext): Promise<WorkerResult> {
      const output = await writeJsonOutput(context.dataDir, module, `${job.id}-note.json`, {
        jobId: job.id,
        title: job.title,
        summary,
        input: job.inputPath ? path.basename(job.inputPath) : null,
      });
      const logs = [summary];
      context.log(summary);
      return {
        ok: true,
        summary,
        logs,
        outputs: [{ path: output, kind: "note", label: path.basename(output) }],
        simulated: false,
      };
    },
  };
}

export const researchWorker = noteWorker(
  "research",
  "research",
  "Research Worker",
  "Bounded research note stored locally. No repository files were written.",
);

export const customWorker = noteWorker(
  "custom",
  "custom",
  "Custom Worker",
  "Custom bot pass stored locally. Source files were not modified.",
);
