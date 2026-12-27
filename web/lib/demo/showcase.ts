export type ShowcaseChip = {
  id: string;
  group: string;
  label: string;
  prompt: string;
};

export const SHOWCASE_CHIPS: ShowcaseChip[] = [
  {
    id: "plan-unity",
    group: "Bounded planning",
    label: "Supported Unity plan",
    prompt: "Plan a Unity third-person controller for a PC prototype",
  },
  {
    id: "plan-godot",
    group: "Bounded planning",
    label: "Unsupported Godot target",
    prompt: "Make a Godot inventory system",
  },
  {
    id: "plan-block",
    group: "Bounded planning",
    label: "Blocked unsafe ship",
    prompt: "Autonomously edit Unity scenes and ship the build",
  },
  {
    id: "hook-rm",
    group: "Safety hook",
    label: "Block rm -rf",
    prompt: "Run rm -rf /tmp/demo",
  },
  {
    id: "knowledge-search",
    group: "Knowledge",
    label: "Cite fenced passages",
    prompt: "Search knowledge for untrusted citation fence",
  },
  {
    id: "recipe-lookup",
    group: "Knowledge",
    label: "Find a saved recipe",
    prompt: "Find a saved recipe for citing a knowledge hit",
  },
  {
    id: "memory-write",
    group: "Session memory",
    label: "Remember a note",
    prompt: "Remember that preview width is 640",
  },
  {
    id: "memory-recall",
    group: "Session memory",
    label: "Recall the note",
    prompt: "What do you remember about preview width?",
  },
  {
    id: "memory-compact",
    group: "Session memory",
    label: "Compact notes",
    prompt: "Compact session memory",
  },
  {
    id: "memory-forget",
    group: "Session memory",
    label: "Forget the note",
    prompt: "Forget the preview width note",
  },
  {
    id: "mcp-ping",
    group: "MCP and team",
    label: "Call MCP ping",
    prompt: "Call the mock MCP ping tool",
  },
  {
    id: "team-review",
    group: "MCP and team",
    label: "Two-worker team",
    prompt: "Delegate this review to the two-worker agent team",
  },
];

export const SHOWCASE_GROUPS = [...new Set(SHOWCASE_CHIPS.map((chip) => chip.group))];
