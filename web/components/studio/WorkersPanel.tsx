"use client";

import { FormEvent, useEffect, useState } from "react";

import type { BotModule, StudioSettings, WatchFolder } from "@/lib/studio/bot-model";
import type { WorkspaceId } from "@/lib/studio/types";
import { EMPTY_TOOL_CONFIG, type LocalToolReport, type ToolConfig } from "@/lib/studio/tools/types";

type ToolRow = { label: string; detail: string };

const MODULE_FOR_WORKSPACE: Record<WorkspaceId, BotModule> = {
  command: "video",
  watch: "video",
  video: "video",
  music: "music",
  image: "image",
  pipeline: "3d",
};

type ToolPathKey = "blenderSkills" | "blenderAgentSkills" | "sfxSkill" | "sfxPython" | "sloptrim" | "explainerVideo" | "scultaPrefix" | "openFactorySpec" | "python" | "node";

const PATH_FIELDS: { key: ToolPathKey; label: string; envVar: string }[] = [
  { key: "blenderSkills", label: "blender-skills-headless", envVar: "AIE_BLENDER_SKILLS" },
  { key: "blenderAgentSkills", label: "blender-agent-skills", envVar: "AIE_BLENDER_AGENT_SKILLS" },
  { key: "sfxSkill", label: "sfx-skill", envVar: "AIE_SFX_SKILL" },
  { key: "sfxPython", label: "sfx Python", envVar: "AIE_SFX_PYTHON" },
  { key: "sloptrim", label: "sloptrim", envVar: "AIE_SLOPTRIM" },
  { key: "explainerVideo", label: "explainer-video", envVar: "AIE_EXPLAINER_VIDEO" },
  { key: "scultaPrefix", label: "Sculta prefix", envVar: "AIE_SCULTA_PREFIX" },
  { key: "openFactorySpec", label: "open-factory-spec", envVar: "AIE_OPEN_FACTORY_SPEC" },
  { key: "python", label: "Python", envVar: "AIE_TOOL_PYTHON" },
  { key: "node", label: "Node", envVar: "AIE_TOOL_NODE" },
];

function showAction(workspaceId: WorkspaceId, toolId: string): boolean {
  if (toolId === "sloptrim" || toolId === "open-factory-spec") return true;
  if ((workspaceId === "video" || workspaceId === "command" || workspaceId === "watch") && toolId === "explainer-video") return true;
  if (workspaceId === "music" && toolId === "sfx-skill") return true;
  if (workspaceId === "pipeline" && (toolId === "blender-skills-headless" || toolId === "blender-agent-skills" || toolId === "sculta")) return true;
  return false;
}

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
  const [localTools, setLocalTools] = useState<LocalToolReport[]>([]);
  const [toolConfig, setToolConfig] = useState<ToolConfig>(EMPTY_TOOL_CONFIG);
  const [settings, setSettings] = useState<StudioSettings | null>(null);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [template, setTemplate] = useState("title-card");
  const [duration, setDuration] = useState("8");
  const [fps, setFps] = useState("30");
  const [projectPath, setProjectPath] = useState("");
  const [scriptPath, setScriptPath] = useState("");
  const [blendPath, setBlendPath] = useState("");
  const [copyText, setCopyText] = useState("");

  useEffect(() => {
    let cancel = false;
    void Promise.all([
      fetch("/api/studio/workers").then((response) => response.json()),
      fetch("/api/studio/production").then((response) => response.json()),
      fetch("/api/studio/tools").then((response) => response.json()),
    ])
      .then(
        ([workers, production, toolBody]: [
          { gpu?: { name?: string; detail?: string }; ollama?: { detail?: string }; adapters?: { id: string; detail: string }[]; localTools?: LocalToolReport[] },
          { settings?: StudioSettings },
          { config?: ToolConfig },
        ]) => {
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
          setLocalTools(workers.localTools ?? []);
          if (toolBody.config) setToolConfig({ ...EMPTY_TOOL_CONFIG, ...toolBody.config });
          if (production.settings) setSettings(production.settings);
        },
      )
      .catch(() => {
        if (!cancel) setNotice("Worker status could not be loaded.");
      });
    return () => {
      cancel = true;
    };
  }, []);

  function updateFolder(id: string, folderPath: string) {
    setSettings((current) => {
      if (!current) return current;
      return {
        ...current,
        watchFolders: current.watchFolders.map((folder) => (folder.id === id ? { ...folder, path: folderPath } : folder)),
      };
    });
  }

  function updateToolPath(key: ToolPathKey, value: string) {
    setToolConfig((current) => ({ ...current, [key]: value }));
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
      const toolsResponse = await fetch("/api/studio/tools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", config: toolConfig }),
      });
      if (!response.ok || !toolsResponse.ok) {
        setNotice("Settings could not be saved.");
        return;
      }
      const saved = (await toolsResponse.json()) as { tools?: LocalToolReport[] };
      if (saved.tools) setLocalTools(saved.tools);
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

  async function runTool(request: Record<string, unknown>) {
    setPending(true);
    setNotice("");
    try {
      const response = await fetch("/api/studio/tools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "invoke", request }),
      });
      const data = (await response.json()) as { summary?: string; error?: string };
      setNotice(data.summary || data.error || "The tool action finished.");
      onUpdated();
    } catch {
      setNotice("The tool action failed.");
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
          Local tools run as programs you install. Missing tools stay off. Source files are never modified or deleted.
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
        <h2 style={{ marginTop: 16 }}>Optional tools</h2>
        <div data-testid="local-tools">
          {localTools.length === 0 ? <p className="aie-muted">Optional tools could not be checked. The rest of Studio keeps working.</p> : null}
          {localTools.map((tool) => (
            <details key={tool.id} className="aie-tool-block">
              <summary>
                <span>{tool.name}</span>
                <span>{tool.available ? (tool.runnable ? "Ready" : "Needs setup") : "Off"} · {tool.license}</span>
              </summary>
              <p className="aie-muted">{tool.detail}</p>
              <p className="aie-muted">{tool.invocation}</p>
              {tool.id === "explainer-video" && showAction(workspaceId, tool.id) ? (
                <>
                  <label className="aie-field">
                    <span>Template id</span>
                    <input aria-label="Explainer template" value={template} onChange={(event) => setTemplate(event.target.value)} />
                  </label>
                  <label className="aie-field">
                    <span>Duration seconds</span>
                    <input aria-label="Explainer duration" value={duration} onChange={(event) => setDuration(event.target.value)} />
                  </label>
                  <label className="aie-field">
                    <span>Frames per second</span>
                    <input aria-label="Explainer fps" value={fps} onChange={(event) => setFps(event.target.value)} />
                  </label>
                  <button
                    type="button"
                    className="aie-btn"
                    disabled={pending || !tool.runnable}
                    onClick={() => void runTool({ toolId: "explainer-video", template, durationSec: Number(duration), fps: Number(fps) })}
                  >
                    Render explainer
                  </button>
                </>
              ) : null}
              {tool.id === "sfx-skill" && showAction(workspaceId, tool.id) ? (
                <>
                  <label className="aie-field">
                    <span>project.json</span>
                    <input aria-label="Sound effect project" value={projectPath} placeholder="Path to project.json" onChange={(event) => setProjectPath(event.target.value)} />
                  </label>
                  <button type="button" className="aie-btn" disabled={pending || !tool.runnable} onClick={() => void runTool({ toolId: "sfx-skill", mode: "render", projectPath })}>
                    Render sound effect
                  </button>
                </>
              ) : null}
              {tool.id === "blender-skills-headless" && showAction(workspaceId, tool.id) ? (
                <>
                  <label className="aie-field">
                    <span>Scene script</span>
                    <input aria-label="Blender scene script" value={scriptPath} placeholder="Path to scene.py" onChange={(event) => setScriptPath(event.target.value)} />
                  </label>
                  <button type="button" className="aie-btn" disabled={pending || !tool.runnable} onClick={() => void runTool({ toolId: "blender-skills-headless", scriptPath })}>
                    Headless render
                  </button>
                </>
              ) : null}
              {tool.id === "blender-agent-skills" && showAction(workspaceId, tool.id) ? (
                <>
                  <label className="aie-field">
                    <span>Blend file</span>
                    <input aria-label="Blend file to audit" value={blendPath} placeholder="Path to scene.blend" onChange={(event) => setBlendPath(event.target.value)} />
                  </label>
                  <button type="button" className="aie-btn" disabled={pending || !tool.runnable} onClick={() => void runTool({ toolId: "blender-agent-skills", blendPath })}>
                    Audit scene
                  </button>
                </>
              ) : null}
              {tool.id === "sculta" && showAction(workspaceId, tool.id) ? (
                <>
                  <label className="aie-field">
                    <span>Prop script</span>
                    <input aria-label="Sculta script" value={scriptPath} placeholder="Path to prop.sculta" onChange={(event) => setScriptPath(event.target.value)} />
                  </label>
                  <button type="button" className="aie-btn" disabled={pending || !tool.runnable} onClick={() => void runTool({ toolId: "sculta", scriptPath })}>
                    Build prop
                  </button>
                </>
              ) : null}
              {tool.id === "sloptrim" ? (
                <>
                  <label className="aie-field">
                    <span>Title, description, or script</span>
                    <textarea aria-label="Copy to score" value={copyText} onChange={(event) => setCopyText(event.target.value)} />
                  </label>
                  <button type="button" className="aie-btn" disabled={pending || !tool.runnable || !copyText.trim()} onClick={() => void runTool({ toolId: "sloptrim", text: copyText })}>
                    Score copy
                  </button>
                </>
              ) : null}
            </details>
          ))}
        </div>
        <details className="aie-tool-block">
          <summary>Tool folders</summary>
          <p className="aie-muted">Leave a path blank to auto-detect. Environment variables override these values. Do not put a machine-specific path in the repo.</p>
          {PATH_FIELDS.map((field) => (
            <label key={field.key} className="aie-field">
              <span>
                {field.label} ({field.envVar})
              </span>
              <input
                aria-label={`${field.label} path`}
                value={typeof toolConfig[field.key] === "string" ? toolConfig[field.key] : ""}
                placeholder="Blank uses auto-detect"
                onChange={(event) => updateToolPath(field.key, event.target.value)}
              />
            </label>
          ))}
          <label className="aie-field">
            <span>Cycles device</span>
            <select
              aria-label="Cycles device"
              value={toolConfig.cyclesDevice}
              onChange={(event) => setToolConfig((current) => ({ ...current, cyclesDevice: event.target.value === "GPU" ? "GPU" : "CPU" }))}
            >
              <option value="CPU">CPU</option>
              <option value="GPU">GPU when the guard is ready</option>
            </select>
          </label>
          <label className="aie-check-row">
            <input
              type="checkbox"
              aria-label="Enable explainer voice"
              checked={toolConfig.explainerVoice}
              onChange={(event) => setToolConfig((current) => ({ ...current, explainerVoice: event.target.checked }))}
            />
            <span>Enable explainer --voice. Leave this off for local-only renders.</span>
          </label>
        </details>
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
              <input aria-label="ffmpeg path" value={settings.ffmpegPath} placeholder="Blank uses AIE_FFMPEG_PATH, then PATH" onChange={(event) => setSettings({ ...settings, ffmpegPath: event.target.value })} />
            </label>
            <label className="aie-field">
              <span>blender path</span>
              <input aria-label="blender path" value={settings.blenderPath} placeholder="Blank uses AIE_BLENDER_PATH, then PATH" onChange={(event) => setSettings({ ...settings, blenderPath: event.target.value })} />
            </label>
            {settings.watchFolders.map((folder: WatchFolder) => (
              <label key={folder.id} className="aie-field">
                <span>{folder.label}</span>
                <input aria-label={`${folder.label} path`} value={folder.path} onChange={(event) => updateFolder(folder.id, event.target.value)} />
              </label>
            ))}
          </>
        ) : null}
        {notice ? (
          <p className="aie-muted" style={{ marginTop: 10 }}>
            {notice}
          </p>
        ) : null}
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
