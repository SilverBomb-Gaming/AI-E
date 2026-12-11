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
  IconClose,
  IconPlus,
  IconSpark,
  IconVideo,
  IconWatch,
} from "./icons";
import { useStudio } from "./studio-context";
import { useStackedStudio } from "./useStackedStudio";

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
  const stacked = useStackedStudio();
  const drawerOpen = state.mobileSheet === "nav";

  return (
    <aside
      className="aie-sidebar"
      id="studio-nav-drawer"
      aria-label="Studios"
      data-testid="nav-drawer"
      inert={stacked && !drawerOpen ? true : undefined}
    >
      <div className="aie-sheet-head">
        <p className="aie-kicker">Workspaces / Bot Team</p>
        <button
          type="button"
          className="aie-sheet-close"
          aria-label="Close workspaces and bot team"
          data-testid="nav-drawer-close"
          onClick={() => dispatch({ type: "closeMobileSheet" })}
        >
          <IconClose size={16} />
        </button>
      </div>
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
