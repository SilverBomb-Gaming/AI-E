import type { BotPresence, Capture, ChatLine, Job, TimelineBar, WorkspaceId } from "./types";

export type BuiltInBotId = "coordinator" | "video" | "music" | "image" | "babylon" | "github";

export type WorkspaceDef = {
  id: WorkspaceId;
  label: string;
  hint: string;
};

export type BotDef = {
  id: BuiltInBotId;
  label: string;
  presence: BotPresence;
  presenceLabel: string;
  topPill: boolean;
};

export const WORKSPACES: readonly WorkspaceDef[] = [
  { id: "command", label: "Command", hint: "Run a bounded plan on this machine" },
  { id: "watch", label: "Watch List", hint: "Review and approve generated assets" },
  { id: "video", label: "Video Autopilot", hint: "Queue a local episode render or a stand-in preview" },
  { id: "music", label: "Music Autopilot", hint: "Queue a local score cue" },
  { id: "image", label: "Image Autopilot", hint: "Queue a local still" },
  { id: "pipeline", label: "3D Pipeline", hint: "Queue a review-gated validation pass" },
];

export const BOTS: readonly BotDef[] = [
  { id: "coordinator", label: "AI-E Coordinator", presence: "active", presenceLabel: "Active", topPill: true },
  { id: "video", label: "Video Bot", presence: "working", presenceLabel: "Alive", topPill: true },
  { id: "music", label: "Music Bot", presence: "idle", presenceLabel: "Idle", topPill: false },
  { id: "image", label: "Image Bot", presence: "idle", presenceLabel: "Idle", topPill: false },
  { id: "babylon", label: "3D / BABYLON Bot", presence: "active", presenceLabel: "Active", topPill: false },
  { id: "github", label: "GitHub Scout", presence: "idle", presenceLabel: "Idle", topPill: false },
];

export const TIMELINE_START_MIN = 15;
export const TIMELINE_END_MIN = 90;
export const TIMELINE_NOW_MIN = 41;

export const INITIAL_CAPTURES: Capture[] = [
  {
    id: "cap-0016",
    code: "WL-2024-05-18_0016",
    title: "Gothic approach, hero take",
    kind: "video",
    badge: "GAME CAPTURE",
    resolution: "3840×2160",
    aspect: "16:9",
    fps: "59.94",
    playheadSec: 767,
    durationSec: 2118,
    status: "pending",
    frame: "50% 62%",
    visual: "still",
  },
  {
    id: "cap-0017",
    code: "WL-2024-05-18_0017",
    title: "Spire lights, second take",
    kind: "video",
    badge: "GAME CAPTURE",
    resolution: "3840×2160",
    aspect: "16:9",
    fps: "59.94",
    playheadSec: 96,
    durationSec: 1480,
    status: "pending",
    frame: "72% 42%",
    visual: "still",
  },
  {
    id: "cap-0018",
    code: "WL-2024-05-18_0018",
    title: "Cliff still, grade B",
    kind: "image",
    badge: "STILL",
    resolution: "3840×2160",
    aspect: "16:9",
    fps: "—",
    playheadSec: 0,
    durationSec: 8,
    status: "pending",
    frame: "80% 28%",
    visual: "still",
  },
  {
    id: "cap-0020",
    code: "WL-2024-05-18_0020",
    title: "Low string cue",
    kind: "audio",
    badge: "CUE",
    resolution: "48 kHz",
    aspect: "stereo",
    fps: "—",
    playheadSec: 14,
    durationSec: 96,
    status: "pending",
    frame: "50% 50%",
    visual: "waveform",
  },
  {
    id: "cap-0021",
    code: "WL-2024-05-18_0021",
    title: "Blockout camera pass",
    kind: "3d",
    badge: "SCENE",
    resolution: "1920×1080",
    aspect: "16:9",
    fps: "60",
    playheadSec: 40,
    durationSec: 240,
    status: "pending",
    frame: "36% 24%",
    visual: "still",
  },
];

export const INITIAL_JOBS: Job[] = [
  {
    id: "job-0016",
    code: "WL-2024-05-18_0016",
    kindLabel: "Video Render",
    status: "completed",
    progress: 100,
    startMin: 28,
    durationMin: 12,
    lane: 1,
    frame: "50% 62%",
  },
  {
    id: "job-0017",
    code: "WL-2024-05-18_0017",
    kindLabel: "Video Render",
    status: "completed",
    progress: 100,
    startMin: 36,
    durationMin: 10,
    lane: 0,
    frame: "72% 42%",
  },
  {
    id: "job-0018",
    code: "WL-2024-05-18_0018",
    kindLabel: "Image Render",
    status: "queued",
    progress: 0,
    startMin: 64,
    durationMin: 12,
    lane: 2,
    frame: "80% 28%",
  },
  {
    id: "job-0019",
    code: "WL-2024-05-18_0019",
    kindLabel: "3D Pipeline",
    status: "queued",
    progress: 0,
    startMin: 78,
    durationMin: 11,
    lane: 3,
    frame: "36% 24%",
  },
];

export const INITIAL_TIMELINE: TimelineBar[] = [
  { id: "t15a", code: "WL-2024-05-18_0015", start: 18, dur: 12, status: "completed", lane: 0 },
  { id: "t16", code: "WL-2024-05-18_0016", start: 24, dur: 10, status: "completed", lane: 1 },
  { id: "t15b", code: "WL-2024-05-18_0015", start: 34, dur: 9, status: "completed", lane: 0 },
  { id: "t17", code: "WL-2024-05-18_0017", start: 48, dur: 14, status: "queued", lane: 2 },
  { id: "t18", code: "WL-2024-05-18_0018", start: 64, dur: 12, status: "queued", lane: 1 },
  { id: "t19", code: "WL-2024-05-18_0019", start: 78, dur: 11, status: "queued", lane: 3 },
];

export const INITIAL_THREADS: Record<string, ChatLine[]> = {
  coordinator: [
    { id: "m-1", role: "user", author: "You", text: "Should we approve this capture?" },
    {
      id: "m-2",
      role: "assistant",
      author: "AI-E Coordinator",
      text: "The scene looks consistent.\nApproving is recommended.",
    },
  ],
  video: [
    {
      id: "m-3",
      role: "assistant",
      author: "Video Bot",
      text: "Caption pass is rendering in the background. I will hold publish until you approve the take.",
    },
  ],
  music: [
    { id: "m-4", role: "assistant", author: "Music Bot", text: "Idle. No stem is queued on this machine." },
  ],
  image: [
    {
      id: "m-8",
      role: "assistant",
      author: "Image Bot",
      text: "Idle. Drop a still in the image inbox and I will copy a preview without touching the original.",
    },
  ],
  babylon: [
    {
      id: "m-5",
      role: "assistant",
      author: "3D / BABYLON Bot",
      text: "Blockout is ready for a local validation pass. I will not edit the scene.",
    },
  ],
  github: [
    {
      id: "m-6",
      role: "assistant",
      author: "GitHub Scout",
      text: "Scout is idle. Ask for a bounded read on the public spine.",
    },
  ],
  team: [
    { id: "m-7", role: "system", author: "Team", text: "Team channel is local to this studio session." },
  ],
};

const WORKSPACE_IDS = new Set<string>(WORKSPACES.map((workspace) => workspace.id));
const BOT_IDS = new Set<string>([...BOTS.map((bot) => bot.id), "team"]);

export function isWorkspaceId(value: string | null | undefined): value is WorkspaceId {
  return typeof value === "string" && WORKSPACE_IDS.has(value);
}

export function isBotId(value: string | null | undefined): value is string {
  if (typeof value !== "string" || !value) return false;
  if (value === "team" || BOT_IDS.has(value)) return true;
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(value);
}

export function authorFor(botId: string): string {
  if (botId === "team") return "Team";
  return BOTS.find((bot) => bot.id === botId)?.label ?? "AI-E";
}

export function kindLabelFor(kind: Capture["kind"]): string {
  switch (kind) {
    case "video":
      return "Video Render";
    case "image":
      return "Image Render";
    case "audio":
      return "Audio Render";
    case "3d":
      return "3D Pipeline";
  }
}
