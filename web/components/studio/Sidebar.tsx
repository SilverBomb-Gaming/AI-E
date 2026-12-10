"use client";

import { BOTS, WORKSPACES } from "@/lib/studio/catalog";
import type { WorkspaceId } from "@/lib/studio/types";

import {
  IconCommand,
  IconCube,
  IconGitHub,
  IconImage,
  IconMark,
  IconMusic,
  IconPlus,
  IconSpark,
  IconVideo,
  IconWatch,
} from "./icons";
import { useStudio } from "./studio-context";

function WorkspaceIcon({ id }: { id: WorkspaceId }) {
  switch (id) {
    case "command":
      return <IconCommand />;
    case "watch":
      return <IconWatch />;
    case "video":
      return <IconVideo />;
    case "music":
      return <IconMusic />;
    case "image":
      return <IconImage />;
    case "pipeline":
      return <IconCube />;
  }
}

function BotIcon({ id }: { id: string }) {
  switch (id) {
    case "coordinator":
      return <IconSpark />;
    case "video":
      return <IconVideo />;
    case "music":
      return <IconMusic />;
    case "babylon":
      return <IconCube />;
    case "github":
      return <IconGitHub />;
    default:
      return <IconMark />;
  }
}

export function Sidebar() {
  const { state, dispatch } = useStudio();

  return (
    <aside className="aie-sidebar" aria-label="Studios">
      <div className="aie-side-block">
        <p className="aie-kicker">Workspaces</p>
        {WORKSPACES.map((workspace) => (
          <button
            key={workspace.id}
            type="button"
            className="aie-nav-item"
            aria-current={state.workspaceId === workspace.id ? "page" : undefined}
            data-testid={`workspace-${workspace.id}`}
            onClick={() => dispatch({ type: "selectWorkspace", workspaceId: workspace.id })}
          >
            <WorkspaceIcon id={workspace.id} />
            <span>{workspace.label}</span>
          </button>
        ))}
      </div>
      <div className="aie-side-block">
        <p className="aie-kicker">Bot Team</p>
        {BOTS.map((bot) => (
          <button
            key={bot.id}
            type="button"
            className="aie-nav-item"
            aria-pressed={state.botId === bot.id}
            data-testid={`bot-${bot.id}`}
            onClick={() => dispatch({ type: "selectBot", botId: bot.id })}
          >
            <BotIcon id={bot.id} />
            <span>{bot.label}</span>
            <i className="aie-dot" data-presence={bot.presence} title={bot.presenceLabel} />
          </button>
        ))}
        <button
          type="button"
          className="aie-team-chat"
          aria-pressed={state.botId === "team"}
          data-testid="bot-team"
          onClick={() => dispatch({ type: "selectBot", botId: "team" })}
        >
          <IconPlus />
          <span>Team Chat</span>
        </button>
      </div>
    </aside>
  );
}
