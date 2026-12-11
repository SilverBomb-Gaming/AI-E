import type { BotModule } from "../bot-model";

export type ToolPaths = {
  ffmpegPath?: string;
  ffprobePath?: string;
  blenderPath?: string;
};

export type WorkerAvailability = {
  available: boolean;
  detail: string;
};

export type WorkerJob = {
  id: string;
  botId: string;
  module: BotModule;
  title: string;
  inputPath?: string;
  watchFolderPath?: string;
};

export type WorkerOutput = {
  path: string;
  kind: string;
  label: string;
};

export type WorkerResult = {
  ok: boolean;
  summary: string;
  logs: string[];
  outputs: WorkerOutput[];
  simulated: boolean;
  resolution?: string;
  aspect?: string;
  durationSec?: number;
};

export type WorkerContext = ToolPaths & {
  dataDir: string;
  demo: boolean;
  log: (line: string) => void;
};

export interface StudioWorkerAdapter {
  id: string;
  module: BotModule;
  label: string;
  checkAvailability(context: WorkerContext): Promise<WorkerAvailability>;
  execute(job: WorkerJob, context: WorkerContext): Promise<WorkerResult>;
}
