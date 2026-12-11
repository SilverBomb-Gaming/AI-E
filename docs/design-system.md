# AI-E Design System

The Studio workstation at `/studio` and any later AI-E surface should share this system.

![Pro Studio Watch List](screenshots/studio-watch-list.png)

![Guide Me highlight](screenshots/studio-guide-overlay.png)

![Theme switcher](screenshots/studio-theme-switcher.png) Tokens live in CSS. The theme registry lives in TypeScript. Components read variables; they do not invent a second palette.

## Tokens

`web/design-system/tokens.css` defines the semantic variables for every theme:

- Surfaces: `--aie-bg`, `--aie-bg-elevated`, `--aie-bg-sunken`, `--aie-bg-input`
- Text: `--aie-text`, `--aie-text-strong`, `--aie-text-muted`, `--aie-text-faint`
- Accent: `--aie-accent`, `--aie-accent-strong`, `--aie-accent-soft`, `--aie-accent-glow`, `--aie-on-accent`
- Status: `--aie-success`, `--aie-danger`, `--aie-idle`
- Chrome: `--aie-border`, `--aie-border-strong`, `--aie-border-width` (`1px`), radii, and the sans/mono stacks

Component rules in `web/design-system/components.css` only reference those variables. A hairline is `var(--aie-border-width) solid var(--aie-border)`.

## Themes

`web/design-system/themes.ts` is the registry. The shell sets `data-theme` on `.aie-studio`. The default is **Pro Studio Workstation**.

| Id | Name | Field | Accent |
| --- | --- | --- | --- |
| `pro-studio` | Pro Studio Workstation | `#141519` / `#1B1D23` | `#E59A2B` amber |
| `precision-minimal` | Precision Minimal | `#0C0F14` obsidian | `#3CB4FF` cyan-blue |
| `silverbomb-flagship` | SilverBomb Flagship | `#141618` gunmetal | `#E4572E` crimson-orange |

The Theme control in the top bar writes the choice to `localStorage` under `aie-studio-theme`. A link such as `/studio?theme=precision-minimal` selects a preset for QC.

### Add a theme

1. Copy a full `data-theme` block in `tokens.css`. Every block must define the variables listed in `REQUIRED_TOKENS`, including the `1px` hairline, both font stacks, and the success/danger colors.
2. Add a `ThemePreset` to `THEMES` in `themes.ts` with the same `id`.
3. Do not edit component CSS unless a new semantic token is required. If you add a token, add it to every theme block and to `REQUIRED_TOKENS`.

## Studio shell

`/studio` is a Next.js route. It does not replace the public spine at `/`.

- **Top bar.** Brand, the persistent background status pill (live elapsed timer), pinned bot pills, Theme switcher, and window chrome. The pill focuses the background activity card and reopens the dock if it was collapsed.
- **Workspaces.** Command, Watch List, Video Autopilot, Music Autopilot, Image Autopilot, 3D Pipeline. Switching a workspace does not change the bot conversation.
- **Bot team.** Coordinator, Video Bot, Music Bot, 3D / BABYLON Bot, GitHub Scout, and Team Chat. Each bot shows a presence dot: active, working, or idle. Choosing a bot only changes the dock.
- **Watch List.** Local playback, Approve, and Revise. Revise asks for a note and an optional image screenshot, then queues a local redo. Empty notes do nothing.
- **Agent dock.** GPU meter, AI Mode / Game Mode, the active thread, Guide Me / Take Over / Background, and the composer. Collapse hides the dock; the status pill brings it back.
- **Bottom pane.** Job queue and render timeline for local renders.

Guide Me draws the amber (or theme accent) focus ring, click ripple, and badge, and does not commit. Take Over uses the same overlay and commits on the following beat: first Approve, then a note in the active thread. Background hides the overlay and leaves the workspace with the operator. Take Back Control, or Escape, returns to user control. Already committed review steps stay committed.

`/studio?mode=guide`, `?mode=takeover`, and `?mode=background` start those states for QC.

### Small screens

Below `1024px` the same tokens and components stack into a scrolling page (`min-height: 100dvh`, `overflow-y: auto`, `overflow-x: hidden`). The workstation grid, `1180px` minimum width, and pane proportions are unchanged at `1024px` and above.

- The sticky header keeps the logo, a full-width background status pill, the Demo/Local badge, settings, and the Theme switcher, plus thumb-sized **Workspaces / Bot Team** and **Agent Chat** toggles. The pill sits on its own row so the Theme control is not clipped at 375px or 390px. The toggles open slide-over drawers. Choosing a workspace or bot closes the drawer and keeps the same thread and workspace pairing as the desktop sidebar.
- Menus and popovers (Watch List more actions, type filter, help, playback details, and Theme) are positioned against the viewport on narrow screens, so they stay at least 12px inside the left and right edges. Outside tap and Escape dismiss them. Settings, Workspaces, and Agent Chat stay full-height drawers within the screen.
- The center column is the active workspace, then Job Queue, then Render Timeline. Approve and Revise share the row. The timeline pans horizontally inside its own scroller.
- Guide Me / Take Over clamps the focus ring, ripple, badge, and Take Back Control control inside the viewport and scrolls the target into view. A composer step opens the chat drawer so the highlight stays on screen.

![Studio on a phone](screenshots/studio-mobile-main.png)

![Workspaces drawer](screenshots/studio-mobile-nav.png)

![Agent chat drawer](screenshots/studio-mobile-chat.png)

## Local data

`GET /api/studio/snapshot` reports either the live local studio (GPU, Ollama, watch folders, and the persisted queue) or the demo catalog when the process is a hosted preview. The page renders the demo catalog immediately, so the workstation still works if the request fails. A `Local` or `Demo` badge in the top bar shows which one is active.

Coordinator, Team Chat, and the specialist bots post to `POST /api/chat`. When a local Ollama model answers, that reply is used. Otherwise Coordinator and Team Chat stay on `plan_bounded_request`, and the other bots stay on `localBotReply`. Command runs `planBoundedRequest` in the browser. Settings, watch folders, and the job queue are described in `docs/local-backend.md`. No fixed drive letters or GPU names belong in this UI.

## Add a workspace

1. Add an id to `WorkspaceId` and a row in `WORKSPACES` (`web/lib/studio/catalog.ts`).
2. Render it from the switch in `web/components/studio/StudioApp.tsx`.
3. Build the view with `aie-workspace`, `aie-ws-head`, and `aie-panel`. Queue local work with `enqueueKind`. Do not call a paid API.

## Add a bot

1. Add an id to `BotId`, a row in `BOTS` (presence, label, and whether it is pinned in the top bar), and a seed thread in `INITIAL_THREADS`.
2. Add a branch in `localBotReply`.
3. The sidebar lists `BOTS` plus Team Chat. No extra nav markup is required for a normal bot.

## Add an overlay target

Put `data-aie-target="your-id"` on the control, then add a step to `GUIDE_SCRIPT` or `TAKEOVER_SCRIPT` in `web/lib/studio/scripts.ts`. Effects are `none`, `approve`, or `note`. Guide steps must stay `none`.

## Tests

From `web/`:

```bash
npm test
```

Theme tests read `tokens.css`. Studio tests cover workspace and bot switching, Approve / Revise, and Guide Me / Take Over / Background without a browser.
