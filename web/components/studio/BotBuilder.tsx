"use client";

import { FormEvent, useState } from "react";

import { BOT_MODULES, type BotModule, type StudioBot, type WatchFolder } from "@/lib/studio/bot-model";

type Draft = {
  name: string;
  role: string;
  module: BotModule;
  systemPrompt: string;
  model: string;
  allowedWatchFolderIds: string[];
  enabled: boolean;
};

export function BotBuilder({
  bot,
  folders,
  onClose,
  onSaved,
}: {
  bot: StudioBot | null;
  folders: WatchFolder[];
  onClose: () => void;
  onSaved: (bots: StudioBot[]) => void;
}) {
  const [draft, setDraft] = useState<Draft>({
    name: bot?.name ?? "",
    role: bot?.role ?? "",
    module: bot?.module ?? "custom",
    systemPrompt: bot?.systemPrompt ?? "",
    model: bot?.model ?? "auto",
    allowedWatchFolderIds: bot?.allowedWatchFolderIds ?? [],
    enabled: bot?.enabled ?? true,
  });
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const response = await fetch(bot ? `/api/studio/bots/${encodeURIComponent(bot.id)}` : "/api/studio/bots", {
        method: bot ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bot: draft }),
      });
      const data = (await response.json()) as { error?: string; bots?: StudioBot[] };
      if (!response.ok || !data.bots) {
        setError(data.error || "The bot could not be saved.");
        return;
      }
      onSaved(data.bots);
      onClose();
    } catch {
      setError("The bot could not be saved.");
    } finally {
      setPending(false);
    }
  }

  async function onDelete() {
    if (!bot || bot.builtIn) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/studio/bots/${encodeURIComponent(bot.id)}`, { method: "DELETE" });
      const data = (await response.json()) as { error?: string; bots?: StudioBot[] };
      if (!response.ok || !data.bots) {
        setError(data.error || "The bot could not be deleted.");
        return;
      }
      onSaved(data.bots);
      onClose();
    } catch {
      setError("The bot could not be deleted.");
    } finally {
      setPending(false);
    }
  }

  function toggleFolder(id: string) {
    setDraft((current) => {
      const has = current.allowedWatchFolderIds.includes(id);
      return {
        ...current,
        allowedWatchFolderIds: has ? current.allowedWatchFolderIds.filter((entry) => entry !== id) : [...current.allowedWatchFolderIds, id],
      };
    });
  }

  return (
    <div className="aie-modal-backdrop" role="presentation" onClick={onClose}>
      <form
        className="aie-modal"
        data-testid="bot-builder"
        role="dialog"
        aria-modal="true"
        aria-label={bot ? "Manage bot" : "New bot"}
        onClick={(event) => event.stopPropagation()}
        onSubmit={onSubmit}
      >
        <h2>{bot ? "Manage Bot" : "New Bot"}</h2>
        <p className="aie-muted" style={{ marginTop: 6 }}>
          {bot?.builtIn ? "Built-in bots can be edited. They stay on the team." : "Custom bots are stored in the local studio data directory."}
        </p>
        <label className="aie-field">
          <span>Name</span>
          <input aria-label="Bot name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </label>
        <label className="aie-field">
          <span>Role</span>
          <input aria-label="Bot role" value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value })} />
        </label>
        <label className="aie-field">
          <span>Module</span>
          <select aria-label="Bot module" className="aie-select" value={draft.module} onChange={(event) => setDraft({ ...draft, module: event.target.value as BotModule })}>
            {BOT_MODULES.map((moduleName) => (
              <option key={moduleName} value={moduleName}>
                {moduleName}
              </option>
            ))}
          </select>
        </label>
        <label className="aie-field">
          <span>Ollama model</span>
          <input aria-label="Ollama model" value={draft.model} placeholder="auto" onChange={(event) => setDraft({ ...draft, model: event.target.value })} />
        </label>
        <label className="aie-field">
          <span>System prompt</span>
          <textarea aria-label="System prompt" value={draft.systemPrompt} onChange={(event) => setDraft({ ...draft, systemPrompt: event.target.value })} />
        </label>
        <label className="aie-check-row">
          <input type="checkbox" checked={draft.enabled} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })} />
          Enabled
        </label>
        {folders.length > 0 ? (
          <fieldset style={{ border: 0, padding: 0, margin: "10px 0 0" }}>
            <legend className="aie-kicker">Allowed watch folders</legend>
            {folders.map((folder) => (
              <label key={folder.id} className="aie-check-row">
                <input type="checkbox" checked={draft.allowedWatchFolderIds.includes(folder.id)} onChange={() => toggleFolder(folder.id)} />
                {folder.label} · {folder.path}
              </label>
            ))}
          </fieldset>
        ) : null}
        {error ? <p className="aie-error">{error}</p> : null}
        <div className="aie-modal-actions">
          <button type="submit" className="aie-btn aie-btn-primary" data-testid="save-bot" disabled={pending}>
            Save bot
          </button>
          <button type="button" className="aie-btn" onClick={onClose}>
            Cancel
          </button>
          {bot && !bot.builtIn ? (
            <button type="button" className="aie-btn" data-testid="delete-bot" disabled={pending} onClick={() => void onDelete()}>
              Delete bot
            </button>
          ) : null}
        </div>
      </form>
    </div>
  );
}
