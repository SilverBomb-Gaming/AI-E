import type { ShotPlan } from "./schema";

export type GoldenExample = {
  id: string;
  prompt: string;
  plan: ShotPlan;
};

const shared = {
  seed: 1729,
  fps: 24,
  width: 640,
  height: 360,
  engine: "workbench" as const,
};

export const GOLDEN_EXAMPLES: readonly GoldenExample[] = [
  {
    id: "kick-orbit-left",
    prompt: "two characters kick a ball, camera orbits left",
    plan: {
      ...shared,
      title: "Two characters kick a ball",
      frameStart: 1,
      frameEnd: 48,
      ground: { size: [12, 8], color: [0.18, 0.2, 0.16] },
      actors: [
        { id: "player_a", kind: "character", color: [0.2, 0.45, 0.9], position: [-1.5, 0, 0], scale: 1 },
        { id: "player_b", kind: "character", color: [0.9, 0.35, 0.2], position: [1.5, 0, 0], scale: 1 },
        { id: "ball", kind: "ball", color: [0.95, 0.85, 0.2], position: [0, 0, 0.25], scale: 0.35 },
      ],
      keys: [
        { actor: "player_a", frame: 1, position: [-1.5, 0, 0] },
        { actor: "player_a", frame: 16, position: [-0.4, 0.1, 0] },
        { actor: "player_a", frame: 32, position: [-1.2, 0, 0] },
        { actor: "ball", frame: 1, position: [0, 0, 0.25] },
        { actor: "ball", frame: 16, position: [0.2, 0, 0.7] },
        { actor: "ball", frame: 32, position: [1.2, 0.2, 0.3] },
        { actor: "player_b", frame: 32, position: [1.5, 0, 0] },
        { actor: "player_b", frame: 40, position: [0.6, -0.1, 0] },
        { actor: "ball", frame: 48, position: [-0.4, -0.4, 0.25] },
      ],
      camera: { mode: "orbit", target: "ball", radius: 6, height: 1.8, startFrame: 1, endFrame: 48, degrees: -120 },
    },
  },
  {
    id: "crate-drop-static",
    prompt: "a crate drops onto the stage and the camera holds still",
    plan: {
      ...shared,
      title: "A crate drops onto the stage",
      frameStart: 1,
      frameEnd: 36,
      ground: { size: [8, 8], color: [0.25, 0.24, 0.22] },
      actors: [{ id: "crate", kind: "box", color: [0.55, 0.36, 0.18], position: [0, 0, 3], scale: 0.8 }],
      keys: [
        { actor: "crate", frame: 1, position: [0, 0, 3] },
        { actor: "crate", frame: 24, position: [0, 0, 0.4] },
        { actor: "crate", frame: 36, position: [0, 0, 0.4] },
      ],
      camera: { mode: "static", target: "crate", radius: 5, height: 2.2, startFrame: 1, endFrame: 36, degrees: 0 },
    },
  },
];
