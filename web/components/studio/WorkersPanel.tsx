"use client";

import { FormEvent, useEffect, useState } from "react";

import type { BotModule, StudioSettings, WatchFolder } from "@/lib/studio/bot-model";
import type { WorkspaceId } from "@/lib/studio/types";

type ToolRow = { label: string; detail: string };

const MODULE_FOR_WORKSPACE: Record<WorkspaceId, BotModule> = {
  command: "video",
  watch: "video",
  video: "video",
  music: "music",
  image: "image",
  pipeline: "3d",
};

export function WorkersPanel({
  workspaceId,
  onClose,
  onUpdated,
}: {
  workspaceId: WorkspaceId;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [tools, setTools] = useState<ToolRow[]>([]);
  const [settings, setSettings] = useState<StudioSettings | null>(null);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancel = false;
    void Promise.all([fetch("/api/studio/workers").then((response) => response.json()), fetch("/api/studio/production").then((response) => response.json())])
      .then(([workers, production]: [{ gpu?: { name?: string; detail?: string }; ollama?: { detail?: string }; adapters?: { id: string; detail: string }[] }, { settings?: StudioSettings }]) => {
        if (cancel) return;
        const adapters = workers.adapters ?? [];
        const ffmpeg = adapters.find((adapter) => adapter.id === "video");
        const blender = adapters.find((adapter) => adapter.id === "3d");
        setTools([
          { label: "ffmpeg", detail: ffmpeg?.detail ?? "ffmpeg not detected" },
          { label: "blender", detail: blender?.detail ?? "blender not detected" },
          { label: "Ollama", detail: workers.ollama?.detail ?? "Ollama not detected" },
          { label: "GPU", detail: workers.gpu?.detail ?? workers.gpu?.name ?? "Local GPU" },
        ]);
        if (production.settings) setSettings(production.settings);
      })
      .catch(() => {
        if (!cancel) setNotice("Worker status could not be loaded.");
      });
    return () => {
      cancel = true;
    };
  }, []);

  function updateFolder(id: string, path: string) {
    setSettings((current) => {
      if (!current) return current;
      return {
        ...current,
        watchFolders: current.watchFolders.map((folder) => (folder.id === id ? { ...folder, path } : folder)),
      };
    });
  }

  async function saveSettings(event?: FormEvent) {
    event?.preventDefault();
    if (!settings) return;
    setPending(true);
    setNotice("");
    try {
      const response = await fetch("/api/studio/production", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "settings", settings }),
      });
      if (!response.ok) {
        setNotice("Settings could not be saved.");
        return;
      }
      setNotice("Workers settings saved.");
      onUpdated();
    } catch {
      setNotice("Settings could not be saved.");
    } finally {
      setPending(false);
    }
  }

  async function runAction(action: "scan" | "enqueue-test") {
    setPending(true);
    setNotice("");
    try {
      const response = await fetch("/api/studio/production", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "scan" ? { action } : { action, module: MODULE_FOR_WORKSPACE[workspaceId] }),
      });
      const data = (await response.json()) as { error?: string; queued?: number };
      if (!response.ok) {
        setNotice(data.error || "The worker action failed.");
        return;
      }
      setNotice(action === "scan" ? `Scan finished. ${data.queued ?? 0} queued.` : "Test job queued.");
      onUpdated();
    } catch {
      setNotice("The worker action failed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="aie-modal-backdrop" role="presentation" onClick={onClose}>
      <form
        className="aie-modal"
        data-testid="workers-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Workers"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => void saveSettings(event)}
      >
        <h2>Workers</h2>
        <p className="aie-muted" style={{ marginTop: 6 }}>
          Local tools run as programs you install. Source files are never modified or deleted.
        </p>
        {tools.map((tool) => (
          <div key={tool.label} className="aie-tool-row">
            <strong>{tool.label}</strong>
            <span>{tool.detail}</span>
          </div>
        ))}
        <div className="aie-modal-actions">
          <button type="button" className="aie-btn aie-btn-primary" data-testid="scan-watch-folders" disabled={pending} onClick={() => void runAction("scan")}>
            Scan Watch Folders Now
          </button>
          <button type="button" className="aie-btn" data-testid="queue-test-job" disabled={pending} onClick={() => void runAction("enqueue-test")}>
            Queue test job
          </button>
        </div>
        {settings ? (
          <>
            <label className="aie-field">
              <span>Ollama model</span>
              <input aria-label="Settings Ollama model" value={settings.ollamaModel} onChange={(event) => setSettings({ ...settings, ollamaModel: event.target.value })} />
            </label>
            <label className="aie-field">
              <span>GPU guard URL</span>
              <input aria-label="GPU guard URL" value={settings.gpuGuardUrl} placeholder="http://127.0.0.1:9/health" onChange={(event) => setSettings({ ...settings, gpuGuardUrl: event.target.value })} />
            </label>
            <label className="aie-field">
              <span>ffmpeg path</span>
              <input aria-label="ffmpeg path" value={settings.ffmpegPath} placeholder="Leave blank to use PATH" onChange={(event) => setSettings({ ...settings, ffmpegPath: event.target.value })} />
            </label>
            <label className="aie-field">
              <span>blender path</span>
              <input aria-label="blender path" value={settings.blenderPath} placeholder="Leave blank to use PATH" onChange={(event) => setSettings({ ...settings, blenderPath: event.target.value })} />
            </label>
            {settings.watchFolders.map((folder: WatchFolder) => (
              <label key={folder.id} className="aie-field">
                <span>{folder.label}</span>
                <input aria-label={`${folder.label} path`} value={folder.path} onChange={(event) => updateFolder(folder.id, event.target.value)} />
              </label>
            ))}
          </>
        ) : null}
        {notice ? <p className="aie-muted" style={{ marginTop: 10 }}>{notice}</p> : null}
        <div className="aie-modal-actions">
          <button type="submit" className="aie-btn aie-btn-primary" disabled={pending || !settings}>
            Save workers
          </button>
          <button type="button" className="aie-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </form>
    </div>
  );
}
