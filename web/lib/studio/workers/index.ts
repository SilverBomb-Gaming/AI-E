import type { BotModule } from "../bot-model";
import { imageWorker } from "./image";
import { musicWorker } from "./music";
import { customWorker, researchWorker } from "./notes";
import { threeDWorker } from "./threed";
import type { StudioWorkerAdapter } from "./types";
import { videoWorker } from "./video";

export type { StudioWorkerAdapter, WorkerAvailability, WorkerContext, WorkerJob, WorkerResult } from "./types";

const ADAPTERS: StudioWorkerAdapter[] = [videoWorker, imageWorker, musicWorker, threeDWorker, researchWorker, customWorker];

export function builtinWorkers(): StudioWorkerAdapter[] {
  return ADAPTERS;
}

export function workerFor(module: BotModule, adapters: StudioWorkerAdapter[] = ADAPTERS): StudioWorkerAdapter {
  return adapters.find((adapter) => adapter.module === module) ?? customWorker;
}
