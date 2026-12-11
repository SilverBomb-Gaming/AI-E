"use client";

import { useEffect, useState } from "react";

import { applySnapshotAction } from "@/lib/studio/snapshot-client";

import { IconClose } from "./icons";
import { useStudio } from "./studio-context";

type WatchModule = "video" | "music" | "image" | "3d";

type WatchFolder = {
  id: string;
  label: string;
  path: string;
  module: WatchModule;
};

type SettingsForm = {
  watchFolders: WatchFolder[];
  ollamaBaseUrl: string;
  selectedModel: string;
  gpuGuardUrl: string;
  enabledModules: { video: boolean; music: boolean; image: boolean; threeD: boolean };
  remoteAccess: { enabled: boolean; apiTokenConfigured: boolean; tokenSource: string };
  dataDir: string;
};

type SystemReport = {
  mode?: "local" | "demo";
  guidance?: string[];
  gpu?: { name?: string; util?: number; source?: string };
  ollama?: { reachable?: boolean; models?: string[]; effectiveModel?: string | null; error?: string };
  gpuGuard?: { configured?: boolean; reachable?: boolean; status?: number };
};

const EMPTY: SettingsForm = {
  watchFolders: [],
  ollamaBaseUrl: "http://127.0.0.1:11434",
  selectedModel: "",
  gpuGuardUrl: "",
  enabledModules: { video: true, music: true, image: true, threeD: true },
  remoteAccess: { enabled: false, apiTokenConfigured: false, tokenSource: "none" },
  dataDir: "",
};

function newFolderId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return `wf_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function payload(form: SettingsForm) {
  return {
    watchFolders: form.watchFolders,
    ollamaBaseUrl: form.ollamaBaseUrl,
    selectedModel: form.selectedModel,
    gpuGuardUrl: form.gpuGuardUrl,
    enabledModules: form.enabledModules,
    remoteAccess: { enabled: form.remoteAccess.enabled },
  };
}

export function SettingsDrawer({ onClose }: { onClose: () => void }) {
  const { dispatch } = useStudio();
  const [form, setForm] = useState<SettingsForm>(EMPTY);
  const [models, setModels] = useState<string[]>([]);
  const [guidance, setGuidance] = useState<string[]>([]);
  const [runtime, setRuntime] = useState<"local" | "demo">("demo");
  const [status, setStatus] = useState("Loading settings…");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({ label: "", path: "", module: "video" as WatchModule });
  const [unlockToken, setUnlockToken] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [settingsResponse, systemResponse] = await Promise.all([
          fetch("/api/studio/settings"),
          fetch("/api/studio/system"),
        ]);
        if (!settingsResponse.ok) throw new Error("settings");
        const settingsBody = (await settingsResponse.json()) as { settings?: SettingsForm };
        const systemBody = systemResponse.ok ? ((await systemResponse.json()) as SystemReport) : {};
        if (cancelled || !settingsBody.settings) return;
        setForm({ ...EMPTY, ...settingsBody.settings, remoteAccess: { ...EMPTY.remoteAccess, ...settingsBody.settings.remoteAccess } });
        setModels(systemBody.ollama?.models ?? []);
        setGuidance(systemBody.guidance ?? []);
        setRuntime(systemBody.mode === "local" ? "local" : "demo");
        setStatus(systemBody.gpu?.name ? `GPU ${systemBody.gpu.name}` : "Settings ready");
      } catch {
        if (!cancelled) setStatus("Settings could not be loaded. Check that this studio can write its data directory.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(next: SettingsForm) {
    setBusy(true);
    try {
      const response = await fetch("/api/studio/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload(next)),
      });
      const body = (await response.json()) as { ok?: boolean; error?: string; settings?: SettingsForm };
      if (!response.ok || !body.settings) {
        setStatus(body.error || "Settings were not saved.");
        return false;
      }
      setForm({ ...EMPTY, ...body.settings, remoteAccess: { ...EMPTY.remoteAccess, ...body.settings.remoteAccess } });
      const snapshot = await fetch("/api/studio/snapshot");
      if (snapshot.ok) dispatch(applySnapshotAction((await snapshot.json()) as Parameters<typeof applySnapshotAction>[0]));
      setStatus("Saved");
      return true;
    } catch {
      setStatus("Settings were not saved.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function testConnection() {
    const saved = await save(form);
    if (!saved) return;
    const response = await fetch("/api/studio/system");
    if (!response.ok) {
      setStatus("Connection test failed.");
      return;
    }
    const report = (await response.json()) as SystemReport;
    setModels(report.ollama?.models ?? []);
    setGuidance(report.guidance ?? []);
    setRuntime(report.mode === "local" ? "local" : "demo");
    const ollama = report.ollama?.reachable
      ? `Ollama connected${report.ollama.effectiveModel ? ` · ${report.ollama.effectiveModel}` : ""}`
      : "Ollama unreachable";
    const guard = !report.gpuGuard?.configured
      ? "GPU guard not set"
      : report.gpuGuard.reachable
        ? "GPU guard reachable"
        : "GPU guard unreachable";
    setStatus(`${report.gpu?.name ?? "GPU unknown"} · ${ollama} · ${guard}`);
  }

  async function unlockBrowser() {
    setBusy(true);
    try {
      const response = await fetch("/api/studio/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: unlockToken }),
      });
      setStatus(response.ok ? "This browser is unlocked for remote access." : "That token was not accepted.");
      if (response.ok) setUnlockToken("");
    } catch {
      setStatus("The browser unlock request did not complete.");
    } finally {
      setBusy(false);
    }
  }

  function addFolder() {
    const folderPath = draft.path.trim();
    if (!folderPath) {
      setStatus("Enter a watch folder path on this machine.");
      return;
    }
    const folder: WatchFolder = {
      id: newFolderId(),
      label: draft.label.trim() || folderPath.split(/[/\\]/).filter(Boolean).at(-1) || "Watch folder",
      path: folderPath,
      module: draft.module,
    };
    setForm((current) => ({ ...current, watchFolders: [...current.watchFolders, folder] }));
    setDraft({ label: "", path: "", module: draft.module });
  }

  return (
    <>
      <button type="button" className="aie-settings-backdrop" aria-label="Close settings" onClick={onClose} />
      <aside className="aie-settings-drawer" role="dialog" aria-modal="true" aria-label="Studio settings" data-testid="settings-drawer">
        <header className="aie-settings-head">
          <div>
            <p className="aie-kicker">Studio</p>
            <h2>Settings</h2>
          </div>
          <span className="aie-runtime-badge" data-runtime={runtime} data-testid="settings-runtime">
            {runtime === "local" ? "Local" : "Demo"}
          </span>
          <button type="button" className="aie-icon-btn" aria-label="Close settings" onClick={onClose}>
            <IconClose size={14} />
          </button>
        </header>

        <p className="aie-settings-status" data-testid="connection-result">
          {status}
        </p>
        {guidance.length > 0 ? (
          <ul className="aie-settings-notes">
            {guidance.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}

        <section>
          <h3>Watch folders</h3>
          <p className="aie-muted">Read-only scan, two folders deep. Media stays on this machine.</p>
          <ul className="aie-folder-list">
            {form.watchFolders.length === 0 ? <li className="aie-muted">No folders yet.</li> : null}
            {form.watchFolders.map((folder) => (
              <li key={folder.id}>
                <span>
                  <strong>{folder.label}</strong>
                  <small>
                    {folder.module} · {folder.path}
                  </small>
                </span>
                <button
                  type="button"
                  className="aie-btn"
                  onClick={() =>
                    setForm((current) => ({
                      ...current,
                      watchFolders: current.watchFolders.filter((entry) => entry.id !== folder.id),
                    }))
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <div className="aie-folder-add">
            <label className="aie-field">
              <span>Label</span>
              <input value={draft.label} aria-label="Watch folder label" onChange={(event) => setDraft((current) => ({ ...current, label: event.target.value }))} />
            </label>
            <label className="aie-field">
              <span>Path</span>
              <input
                value={draft.path}
                aria-label="Watch folder path"
                data-testid="watch-folder-path"
                placeholder="~/Videos or an absolute path"
                onChange={(event) => setDraft((current) => ({ ...current, path: event.target.value }))}
              />
            </label>
            <label className="aie-field">
              <span>Module</span>
              <select
                aria-label="Watch folder module"
                value={draft.module}
                onChange={(event) => setDraft((current) => ({ ...current, module: event.target.value as WatchModule }))}
              >
                <option value="video">Video</option>
                <option value="music">Music</option>
                <option value="image">Image</option>
                <option value="3d">3D</option>
              </select>
            </label>
            <button type="button" className="aie-btn" data-testid="add-watch-folder" onClick={addFolder}>
              Add folder
            </button>
          </div>
        </section>

        <section>
          <h3>Models</h3>
          <label className="aie-field">
            <span>Ollama base URL</span>
            <input
              value={form.ollamaBaseUrl}
              aria-label="Ollama base URL"
              onChange={(event) => setForm((current) => ({ ...current, ollamaBaseUrl: event.target.value }))}
            />
          </label>
          <label className="aie-field">
            <span>Model</span>
            <input
              list="aie-ollama-models"
              value={form.selectedModel}
              aria-label="Ollama model"
              placeholder="Auto-pick the first installed model"
              onChange={(event) => setForm((current) => ({ ...current, selectedModel: event.target.value }))}
            />
            <datalist id="aie-ollama-models">
              {models.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
          </label>
          <label className="aie-field">
            <span>GPU guard URL</span>
            <input
              value={form.gpuGuardUrl}
              aria-label="GPU guard URL"
              placeholder="Optional http://127.0.0.1:8765"
              onChange={(event) => setForm((current) => ({ ...current, gpuGuardUrl: event.target.value }))}
            />
          </label>
          <button type="button" className="aie-btn" data-testid="test-connection" disabled={busy} onClick={() => void testConnection()}>
            Test Ollama and GPU
          </button>
        </section>

        <section>
          <h3>Modules</h3>
          <div className="aie-module-grid">
            {(
              [
                ["video", "Video"],
                ["music", "Music"],
                ["image", "Image"],
                ["threeD", "3D"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="aie-check">
                <input
                  type="checkbox"
                  checked={form.enabledModules[key]}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      enabledModules: { ...current.enabledModules, [key]: event.target.checked },
                    }))
                  }
                />
                {label}
              </label>
            ))}
          </div>
        </section>

        <section className="aie-remote-card" data-testid="remote-access-card">
          <h3>Remote access</h3>
          <p className="aie-muted">
            Tailscale or a Cloudflare Tunnel can reach this studio without a public port. Localhost on this PC stays open. Other clients send
            Authorization: Bearer, or unlock this browser below. Check the link with GET /api/studio/health.
          </p>
          <label className="aie-check">
            <input
              type="checkbox"
              checked={form.remoteAccess.enabled}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  remoteAccess: { ...current.remoteAccess, enabled: event.target.checked },
                }))
              }
            />
            Require a bearer token off this machine
          </label>
          <p className="aie-muted">
            Token: {form.remoteAccess.apiTokenConfigured ? `configured (${form.remoteAccess.tokenSource})` : "not configured yet"}.
            {form.dataDir ? ` Data directory: ${form.dataDir}` : ""}
          </p>
          {form.remoteAccess.enabled ? (
            <div className="aie-folder-add">
              <label className="aie-field">
                <span>Browser unlock token</span>
                <input
                  type="password"
                  value={unlockToken}
                  aria-label="Browser unlock token"
                  autoComplete="off"
                  onChange={(event) => setUnlockToken(event.target.value)}
                />
              </label>
              <button type="button" className="aie-btn" disabled={busy || !unlockToken.trim()} onClick={() => void unlockBrowser()}>
                Unlock this browser
              </button>
            </div>
          ) : null}
        </section>

        <div className="aie-inline-actions">
          <button type="button" className="aie-btn aie-btn-primary" data-testid="settings-save" disabled={busy} onClick={() => void save(form)}>
            Save settings
          </button>
          <button type="button" className="aie-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </aside>
    </>
  );
}
