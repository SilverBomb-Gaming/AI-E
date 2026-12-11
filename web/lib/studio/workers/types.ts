import type { BotModule } from "../bot-model";
import type { ToolActionRequest } from "../tools/types";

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
  toolRequest?: ToolActionRequest;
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
  gpuGuardUrl?: string;
  /** When set, replaces process.env for optional-tool detection. */
  env?: Record<string, string | undefined>;
  /** When set, replaces the account home for optional-tool auto-detect. */
  home?: string;
  log: (line: string) => void;
};

export interface StudioWorkerAdapter {
  id: string;
  module: BotModule;
  label: string;
  checkAvailability(context: WorkerContext): Promise<WorkerAvailability>;
  execute(job: WorkerJob, context: WorkerContext): Promise<WorkerResult>;
}
