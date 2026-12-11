"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { validateAttachment } from "@/lib/studio/attachments";
import { formatTimecode } from "@/lib/studio/format";
import { displayedCapture } from "@/lib/studio/reducer";
import type { Capture, CaptureFilter, CaptureStatus } from "@/lib/studio/types";

import {
  IconFilter,
  IconFullscreen,
  IconHelp,
  IconMore,
  IconNext,
  IconPause,
  IconPlay,
  IconPrev,
  IconSettings,
  IconThumbDown,
  IconThumbUp,
  IconVolume,
} from "./icons";
import { useStudio } from "./studio-context";
import { useAnchoredOverlay, useDismissOnOutside } from "./useAnchoredOverlay";

const FILTERS: { id: CaptureFilter; label: string }[] = [
  { id: "all", label: "All Types" },
  { id: "video", label: "Video" },
  { id: "image", label: "Image" },
  { id: "audio", label: "Audio" },
  { id: "3d", label: "3D" },
];

function MediaStage({
  capture,
  playing,
  volume,
  onClock,
}: {
  capture: Capture;
  playing: boolean;
  volume: number;
  onClock: (clock: { id: string; current: number; duration: number }) => void;
}) {
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);

  useEffect(() => {
    const node = mediaRef.current;
    if (!node) return;
    node.volume = Math.max(0, Math.min(1, volume / 100));
  }, [volume, capture.id]);

  useEffect(() => {
    const node = mediaRef.current;
    if (!node) return;
    if (playing) {
      void node.play().catch(() => undefined);
      return;
    }
    node.pause();
  }, [playing, capture.id]);

  if (capture.mediaUrl && capture.kind === "video") {
    return (
      <video
        ref={(node) => {
          mediaRef.current = node;
        }}
        className="aie-local-media"
        src={capture.mediaUrl}
        playsInline
        preload="metadata"
        onLoadedMetadata={(event) =>
          onClock({ id: capture.id, current: event.currentTarget.currentTime, duration: event.currentTarget.duration || 0 })
        }
        onTimeUpdate={(event) =>
          onClock({ id: capture.id, current: event.currentTarget.currentTime, duration: event.currentTarget.duration || 0 })
        }
      />
    );
  }

  if (capture.mediaUrl && capture.kind === "audio") {
    return (
      <>
        <Waveform />
        <audio
          ref={(node) => {
            mediaRef.current = node;
          }}
          src={capture.mediaUrl}
          preload="metadata"
          onLoadedMetadata={(event) =>
            onClock({ id: capture.id, current: event.currentTarget.currentTime, duration: event.currentTarget.duration || 0 })
          }
          onTimeUpdate={(event) =>
            onClock({ id: capture.id, current: event.currentTarget.currentTime, duration: event.currentTarget.duration || 0 })
          }
        />
      </>
    );
  }

  if (capture.mediaUrl && capture.kind === "image") {
    // Local watch-folder bytes are served by the studio media route, not the image optimizer.
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="aie-local-media" src={capture.mediaUrl} alt={capture.title} />;
  }

  if (capture.mediaUrl && capture.kind === "3d") {
    return (
      <div className="aie-model-note">
        <strong>{capture.title}</strong>
        <p>Local 3D model. Open it from the watch folder on this machine.</p>
      </div>
    );
  }

  if (capture.visual === "waveform") return <Waveform />;

  return (
    <Image
      src="/studio/capture-gothic-city.jpg"
      alt={`Preview still for ${capture.code}, an armored explorer facing a gothic city at night`}
      fill
      priority={capture.id === "cap-0016"}
      sizes="70vw"
      style={{ objectFit: "cover", objectPosition: capture.frame }}
    />
  );
}

function Waveform() {
  return (
    <div className="aie-waveform" aria-hidden="true">
      {[18, 32, 48, 26, 64, 40, 22, 52, 30, 44, 20, 36, 58, 24, 42].map((height, index) => (
        <span key={height + index} style={{ height, animationDelay: `${index * 0.08}s` }} />
      ))}
    </div>
  );
}

function reviewLabel(status: CaptureStatus): string {
  if (status === "approved") return "APPROVED";
  if (status === "revision") return "REVISION QUEUED";
  return "IN REVIEW";
}

export function WatchList() {
  const { state, dispatch, queueLocalJob } = useStudio();
  const capture = displayedCapture(state);
  const playerRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const helpRootRef = useRef<HTMLDivElement>(null);
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const moreRootRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const filterRootRef = useRef<HTMLDivElement>(null);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const playbackRootRef = useRef<HTMLSpanElement>(null);
  const playbackButtonRef = useRef<HTMLButtonElement>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const helpStyle = useAnchoredOverlay(helpOpen, helpButtonRef, { width: 320, align: "start", height: 140 });
  const moreStyle = useAnchoredOverlay(moreOpen, moreButtonRef, { width: 220, align: "end", height: 112 });
  const filterStyle = useAnchoredOverlay(filterOpen, filterButtonRef, { width: 200, align: "end", height: 220 });
  const playbackStyle = useAnchoredOverlay(settingsOpen, playbackButtonRef, { width: 240, align: "end", height: 120 });
  useDismissOnOutside(helpOpen, helpRootRef, () => setHelpOpen(false));
  useDismissOnOutside(moreOpen, moreRootRef, () => setMoreOpen(false));
  useDismissOnOutside(filterOpen, filterRootRef, () => setFilterOpen(false));
  useDismissOnOutside(settingsOpen, playbackRootRef, () => setSettingsOpen(false));
  const [volume, setVolume] = useState(100);
  const [copied, setCopied] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [clock, setClock] = useState<{ id: string; current: number; duration: number } | null>(null);

  async function copyCode() {
    if (!capture) return;
    try {
      await navigator.clipboard.writeText(capture.code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
    setMoreOpen(false);
  }

  function onAttach(file: File | undefined) {
    if (!file) return;
    const problem = validateAttachment(file);
    if (problem) {
      setAttachError(problem);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === "string" ? reader.result : null;
      dispatch({ type: "attachScreenshot", name: file.name, url });
      setAttachError(null);
    };
    reader.readAsDataURL(file);
  }

  function fullscreen() {
    const node = playerRef.current;
    if (!node) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void node.requestFullscreen();
  }

  function openTypeFilter() {
    if (window.matchMedia("(max-width: 1023px)").matches) {
      setFilterOpen((open) => !open);
      setMoreOpen(false);
      setHelpOpen(false);
      return;
    }
    const node = selectRef.current;
    if (node && typeof node.showPicker === "function") {
      try {
        node.showPicker();
        return;
      } catch {
        // showPicker throws if the browser rejects it; focus still opens the control.
      }
    }
    node?.focus();
  }

  return (
    <section className="aie-workspace" aria-label="Watch List" data-testid="watch-list">
      <header className="aie-ws-head">
        <div ref={helpRootRef}>
          <h1>
            WATCH LIST
            <button
              type="button"
              ref={helpButtonRef}
              className="aie-icon-btn"
              aria-expanded={helpOpen}
              aria-label="About Watch List"
              onClick={() => {
                setHelpOpen((open) => !open);
                setMoreOpen(false);
                setFilterOpen(false);
              }}
            >
              <IconHelp size={14} />
            </button>
          </h1>
          <p>Review and approve generated assets</p>
          {helpOpen ? (
            <div className="aie-help" role="note" style={helpStyle}>
              Approve keeps the take. Revise queues a local redo with your note and an optional screenshot. Nothing is published from this studio. Escape returns control during Guide Me or Take Over.
            </div>
          ) : null}
        </div>
        <div className="aie-ws-tools">
          <button
            type="button"
            className="aie-icon-btn"
            aria-label="Focus type filter"
            aria-expanded={filterOpen}
            aria-controls="asset-type-menu"
            onClick={openTypeFilter}
          >
            <IconFilter size={14} />
          </button>
          <div className="aie-anchor" ref={moreRootRef}>
            <button
              type="button"
              ref={moreButtonRef}
              className="aie-icon-btn"
              aria-label="More capture actions"
              aria-expanded={moreOpen}
              aria-haspopup="menu"
              onClick={() => {
                setMoreOpen((open) => !open);
                setFilterOpen(false);
                setHelpOpen(false);
              }}
            >
              <IconMore size={14} />
            </button>
            {moreOpen ? (
              <div className="aie-menu" role="menu" style={moreStyle}>
                <button type="button" role="menuitem" onClick={() => void copyCode()}>
                  {copied ? "Copied asset id" : "Copy asset id"}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    queueLocalJob(capture?.kind === "image" ? "Image Render" : capture?.kind === "audio" ? "Audio Render" : capture?.kind === "3d" ? "3D Pipeline" : "Video Render");
                    setMoreOpen(false);
                  }}
                >
                  Queue local render
                </button>
              </div>
            ) : null}
          </div>
          <div className="aie-anchor aie-filter-pop" ref={filterRootRef}>
            <button
              type="button"
              ref={filterButtonRef}
              className="aie-select aie-select-custom"
              aria-haspopup="listbox"
              aria-expanded={filterOpen}
              aria-controls="asset-type-menu"
              data-aie-target="filter"
              data-testid="type-filter-mobile"
              onClick={() => {
                setFilterOpen((open) => !open);
                setMoreOpen(false);
                setHelpOpen(false);
              }}
            >
              {FILTERS.find((filter) => filter.id === state.filter)?.label ?? "All Types"}
            </button>
            {filterOpen ? (
              <div className="aie-menu" id="asset-type-menu" role="listbox" aria-label="Asset type" style={filterStyle}>
                {FILTERS.map((filter) => (
                  <button
                    key={filter.id}
                    type="button"
                    role="option"
                    aria-selected={filter.id === state.filter}
                    onClick={() => {
                      dispatch({ type: "setFilter", filter: filter.id });
                      setFilterOpen(false);
                    }}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <select
            ref={selectRef}
            className="aie-select aie-select-native"
            aria-label="Asset type"
            data-aie-target="filter"
            data-testid="type-filter"
            value={state.filter}
            onChange={(event) => dispatch({ type: "setFilter", filter: event.target.value as CaptureFilter })}
          >
            {FILTERS.map((filter) => (
              <option key={filter.id} value={filter.id}>
                {filter.label}
              </option>
            ))}
          </select>
        </div>
      </header>

      {capture ? (
        <div className="aie-player" ref={playerRef} data-playing={state.playing ? "true" : "false"}>
          <div className="aie-stage-still">
            <MediaStage
              capture={capture}
              playing={state.playing}
              volume={volume}
              onClock={(next) => setClock((current) => (current && current.id === next.id && current.current === next.current ? current : next))}
            />
            <div className="aie-still-top">
              <span style={{ display: "flex", gap: 8 }}>
                <span className="aie-capture-badge">{capture.badge}</span>
                {capture.status === "pending" ? null : (
                  <span className="aie-review-chip" data-status={capture.status}>
                    {reviewLabel(capture.status)}
                  </span>
                )}
              </span>
              <div className="aie-still-meta">
                <div>
                  {capture.resolution} · {capture.aspect}
                </div>
                <div>{capture.fps === "—" ? capture.title : `${capture.fps} FPS`}</div>
              </div>
            </div>
            <div className="aie-scrim">
              <span className="aie-timecode">
                {formatTimecode(clock?.id === capture.id ? clock.current : capture.playheadSec)} /{" "}
                {formatTimecode(clock?.id === capture.id && clock.duration > 0 ? clock.duration : capture.durationSec)}
              </span>
            </div>
          </div>
          <div className="aie-transport">
            <button type="button" aria-label="Previous capture" onClick={() => dispatch({ type: "stepCapture", delta: -1 })}>
              <IconPrev />
            </button>
            <button
              type="button"
              className="aie-play"
              data-aie-target="play"
              aria-label={state.playing ? "Pause" : "Play"}
              aria-pressed={state.playing}
              onClick={() => dispatch({ type: "togglePlay" })}
            >
              {state.playing ? <IconPause /> : <IconPlay />}
            </button>
            <button type="button" aria-label="Next capture" onClick={() => dispatch({ type: "stepCapture", delta: 1 })}>
              <IconNext />
            </button>
            <label className="aie-volume">
              <IconVolume size={15} />
              <input
                type="range"
                min={0}
                max={100}
                value={volume}
                aria-label="Volume"
                onChange={(event) => setVolume(Number(event.target.value))}
              />
              {volume}%
            </label>
            <span ref={playbackRootRef}>
              <button
                type="button"
                ref={playbackButtonRef}
                aria-label="Playback details"
                aria-expanded={settingsOpen}
                onClick={() => setSettingsOpen((open) => !open)}
              >
                <IconSettings size={15} />
              </button>
              {settingsOpen ? (
                <div className="aie-pop" style={playbackStyle}>
                  <strong>{capture.code}</strong>
                  <p>
                    {capture.resolution} · {capture.aspect} · {capture.fps} FPS
                  </p>
                  <p>Local playback. No cloud transcode.</p>
                </div>
              ) : null}
            </span>
            <button type="button" aria-label="Fullscreen player" onClick={fullscreen}>
              <IconFullscreen size={15} />
            </button>
          </div>
        </div>
      ) : (
        <div className="aie-empty">
          <div>
            <p>No captures in this type.</p>
            <button type="button" className="aie-btn" style={{ marginTop: 10 }} onClick={() => dispatch({ type: "setFilter", filter: "all" })}>
              Show all types
            </button>
          </div>
        </div>
      )}

      <div className="aie-decisions">
        <button
          type="button"
          className="aie-decision"
          data-aie-target="approve"
          data-testid="approve"
          disabled={!capture || capture.status === "approved"}
          onClick={() => dispatch({ type: "approveActive" })}
        >
          <IconThumbUp size={22} />
          <span>
            <strong>{capture?.status === "approved" ? "APPROVED" : "APPROVE"}</strong>
            <small>Thumbs Up</small>
          </span>
        </button>
        <button
          type="button"
          className="aie-decision"
          data-tone="danger"
          data-aie-target="revise"
          data-testid="revise"
          disabled={!capture}
          onClick={() => dispatch({ type: "openRevise" })}
        >
          <IconThumbDown size={22} />
          <span>
            <strong>REVISE</strong>
            <small>Thumbs Down</small>
          </span>
        </button>
      </div>

      {state.revisionOpen ? (
        <form
          className="aie-revise"
          data-testid="revision-form"
          onSubmit={(event) => {
            event.preventDefault();
            dispatch({ type: "queueRevision" });
          }}
        >
          <label htmlFor="revision-note">Revision note</label>
          <textarea
            id="revision-note"
            data-testid="revision-note"
            value={state.revisionDraft}
            placeholder="What should the redo fix?"
            onChange={(event) => dispatch({ type: "setRevisionDraft", value: event.target.value })}
          />
          <div className="aie-revise-actions">
            <label className="aie-file">
              Attach screenshot
              <input
                type="file"
                accept="image/*"
                data-testid="revision-file"
                onChange={(event) => onAttach(event.target.files?.[0])}
              />
            </label>
            <button type="submit" className="aie-btn aie-btn-primary" data-testid="queue-redo" disabled={!state.revisionDraft.trim()}>
              Queue redo
            </button>
            <button type="button" className="aie-btn" onClick={() => dispatch({ type: "closeRevise" })}>
              Cancel
            </button>
          </div>
          {state.revisionAttachmentName ? (
            <div className="aie-attach-preview">
              {state.revisionAttachmentUrl ? (
                // Local data URLs are not valid next/image sources.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={state.revisionAttachmentUrl} alt="Attached screenshot preview" />
              ) : null}
              <span>{state.revisionAttachmentName}</span>
              <button type="button" className="aie-btn" onClick={() => dispatch({ type: "clearAttachment" })}>
                Remove
              </button>
            </div>
          ) : null}
          {attachError ? <p className="aie-error">{attachError}</p> : null}
        </form>
      ) : null}
    </section>
  );
}
