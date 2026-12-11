"use client";

import { useState } from "react";

import { botPresence, type StudioBot, type WatchFolder } from "@/lib/studio/bot-model";
import { WORKSPACES } from "@/lib/studio/catalog";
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
import { BotBuilder } from "./BotBuilder";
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

function BotIcon({ id, module }: { id: string; module?: string }) {
  switch (module ?? id) {
    case "coordinator":
      return <IconSpark />;
    case "video":
      return <IconVideo />;
    case "music":
      return <IconMusic />;
    case "image":
      return <IconImage />;
    case "3d":
    case "babylon":
      return <IconCube />;
    case "research":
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
  const [builder, setBuilder] = useState<StudioBot | null | "new">(null);
  const [folders, setFolders] = useState<WatchFolder[]>([]);

  async function openBuilder(next: StudioBot | null) {
    try {
      const response = await fetch("/api/studio/production");
      if (response.ok) {
        const data = (await response.json()) as { settings?: { watchFolders?: WatchFolder[] } };
        setFolders(data.settings?.watchFolders ?? []);
      }
    } catch {
      setFolders([]);
    }
    setBuilder(next ?? "new");
  }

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
        {state.roster.map((bot) => {
          const presence = botPresence(bot);
          return (
            <button
              key={bot.id}
              type="button"
              className="aie-nav-item"
              aria-pressed={state.botId === bot.id}
              data-testid={`bot-${bot.id}`}
              data-enabled={bot.enabled ? "true" : "false"}
              onClick={() => dispatch({ type: "selectBot", botId: bot.id })}
            >
              <BotIcon id={bot.id} module={bot.module} />
              <span>{bot.name}</span>
              <i className="aie-dot" data-presence={presence.presence} title={presence.label} />
            </button>
          );
        })}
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
        <div className="aie-bot-tools">
          <button type="button" className="aie-btn" data-testid="new-bot" onClick={() => void openBuilder(null)}>
            + New Bot
          </button>
          <button
            type="button"
            className="aie-btn"
            data-testid="manage-bot"
            onClick={() => {
              const selected = state.roster.find((bot) => bot.id === state.botId) ?? state.roster[0];
              if (selected) void openBuilder(selected);
            }}
          >
            Manage Bot
          </button>
        </div>
      </div>
      {builder ? (
        <BotBuilder
          bot={builder === "new" ? null : builder}
          folders={folders}
          onClose={() => setBuilder(null)}
          onSaved={(bots) => {
            dispatch({ type: "applyServer", patch: { roster: bots } });
            if (builder !== "new" && builder && !bots.some((bot) => bot.id === state.botId)) {
              dispatch({ type: "selectBot", botId: "coordinator" });
            }
          }}
        />
      ) : null}
    </aside>
  );
}
