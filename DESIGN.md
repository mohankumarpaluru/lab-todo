---
version: alpha
name: lab / todo — Kinetic Precision Workspace
description: Private daily task, Kanban, and focus dial instrument across Obsidian, Warm Paper, and E-Ink Mono surfaces.
colors:
  # Obsidian (default dark surface)
  obsidian-canvas: "#0B0B0A"
  obsidian-surface: "#131312"
  obsidian-raised: "#1C1C1A"
  obsidian-recessed: "#0E0E0D"
  obsidian-dock: "#151513"
  obsidian-border: "#282825"
  obsidian-border-strong: "#3A3A35"
  obsidian-ink: "#EFEFEB"
  obsidian-muted: "#96968E"
  obsidian-dim: "#85857D"
  obsidian-accent: "#F0784B"
  obsidian-on-accent: "#111110"
  obsidian-danger: "#F0605D"
  obsidian-break: "#68B68A"

  # Warm Paper (light surface)
  paper-canvas: "#F5F4EE"
  paper-surface: "#FFFFFF"
  paper-raised: "#EAE8E0"
  paper-recessed: "#EFEDE6"
  paper-border: "#D9D7CD"
  paper-border-strong: "#C2C0B5"
  paper-ink: "#161614"
  paper-muted: "#5C5C55"
  paper-dim: "#66665F"
  paper-accent: "#B23A10"
  paper-on-accent: "#FFFFFF"
  paper-danger: "#C0302E"
  paper-break: "#1F7A4D"
  paper-swatch-terracotta: "#B84318"
  paper-swatch-cobalt: "#2F62C4"
  paper-swatch-sage: "#2E7D52"
  paper-swatch-ochre: "#946200"
  paper-swatch-plum: "#7E4FAE"
  paper-swatch-slate: "#5A6776"
  paper-priority-high: "#C0302E"
  paper-priority-medium: "#946200"
  paper-priority-low: "#5A6776"
  paper-status-backlog: "#5A6776"
  paper-status-todo: "#66665F"
  paper-status-progress: "#2F62C4"
  paper-status-done: "#2E7D52"

  # E-Ink Mono (strict monochrome surface)
  eink-canvas: "#F8F8F8"
  eink-surface: "#FFFFFF"
  eink-raised: "#ECECEC"
  eink-recessed: "#F2F2F2"
  eink-border: "#1A1A1A"
  eink-border-strong: "#0D0D0D"
  eink-ink: "#0B0B0B"
  eink-muted: "#404040"
  eink-dim: "#666666"
  eink-accent: "#0B0B0B"
  eink-on-accent: "#FFFFFF"

  # Semantic aliases (default dark tokens)
  primary: "{colors.obsidian-ink}"
  tertiary: "{colors.obsidian-accent}"
  neutral: "{colors.obsidian-canvas}"
  surface: "{colors.obsidian-surface}"
  on-surface: "{colors.obsidian-ink}"
  error: "{colors.obsidian-danger}"

  # Optional blue-palette alternate for dark tile / brand accents
  alt-cyan-tile-accent: "#59DDFD"

  # Curated board accents (Obsidian / Dark)
  swatch-terracotta: "#F0784B"
  swatch-cobalt: "#6B9DF2"
  swatch-sage: "#68B68A"
  swatch-ochre: "#E2A84D"
  swatch-plum: "#B488D9"
  swatch-slate: "#8F9BA8"

  # Priority & column status dots (Obsidian / Dark)
  priority-high: "#EE6A67"
  priority-medium: "#E0A44B"
  priority-low: "#8F9BA8"
  status-backlog: "#7F8790"
  status-todo: "#96968E"
  status-progress: "#6B9DF2"
  status-done: "#58B884"

typography:
  display-dial:
    fontFamily: Monaspace Neon
    fontSize: 48px
    fontWeight: 600
    lineHeight: 1.0
    letterSpacing: -0.02em
    fontFeature: tnum
  headline-lg:
    fontFamily: Geist
    fontSize: 22px
    fontWeight: 600
    lineHeight: 1.27
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: -0.01em
  wordmark:
    fontFamily: Monaspace Neon
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.0
    letterSpacing: -0.02em
  body-md:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.57
  body-sm:
    fontFamily: Geist
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.38
  ui-button:
    fontFamily: Geist
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.38
  label-mono-md:
    fontFamily: Monaspace Neon
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.33
    fontFeature: tnum
  label-mono-sm:
    fontFamily: Monaspace Neon
    fontSize: 11px
    fontWeight: 500
    lineHeight: 1.2
    fontFeature: tnum
  eyebrow:
    fontFamily: Monaspace Neon
    fontSize: 10px
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: 0.14em

rounded:
  none: 0px
  xs: 4px
  sm: 5px
  md: 8px
  lg: 10px
  xl: 14px
  full: 9999px

spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 24px
  topbar: 50px
  dot-grid: 20px

components:
  button-primary:
    backgroundColor: "{colors.obsidian-accent}"
    textColor: "{colors.obsidian-on-accent}"
    typography: "{typography.ui-button}"
    rounded: "{rounded.lg}"
    height: 36px
    padding: 14px
  button-primary-sm:
    backgroundColor: "{colors.obsidian-accent}"
    textColor: "{colors.obsidian-on-accent}"
    typography: "{typography.ui-button}"
    rounded: "{rounded.lg}"
    height: 32px
    padding: 10px
  button-outline:
    backgroundColor: "{colors.obsidian-surface}"
    textColor: "{colors.obsidian-ink}"
    typography: "{typography.ui-button}"
    rounded: "{rounded.lg}"
    height: 36px
    padding: 14px
  input-field:
    backgroundColor: "{colors.obsidian-canvas}"
    textColor: "{colors.obsidian-ink}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    height: 36px
    padding: 12px
  keycap:
    backgroundColor: "{colors.obsidian-raised}"
    textColor: "{colors.obsidian-muted}"
    typography: "{typography.label-mono-md}"
    rounded: "{rounded.sm}"
    height: 20px
    padding: 5px
  card-surface:
    backgroundColor: "{colors.obsidian-surface}"
    textColor: "{colors.obsidian-ink}"
    rounded: "{rounded.lg}"
    padding: 16px
  dialog-surface:
    backgroundColor: "{colors.obsidian-surface}"
    textColor: "{colors.obsidian-ink}"
    rounded: "{rounded.xl}"
    padding: 24px
  checklist-badge:
    backgroundColor: "{colors.obsidian-recessed}"
    textColor: "{colors.obsidian-muted}"
    typography: "{typography.label-mono-sm}"
    rounded: "{rounded.xs}"
    height: 18px
    padding: 4px
---

# lab / todo — Design Specification

## Overview
`lab / todo` is a private, keyboard-first daily task, Kanban, and Pomodoro focus workspace inspired by machined hardware instruments (Braun / Dieter Rams / Teenage Engineering) and Swiss drafting grids. The interface stays quiet, tactile, and monochrome-grounded so tasks, progress hairlines, and the single active focus session carry all visual tension.

- **Audience:** Individuals and small invite-only teams managing boards, daily slots, and deep focus blocks.
- **Core tone:** Precision, restraint, tactile feedback—never noisy gradients, decorative blobs, or confetti.
- **Source of truth in code:** Tokens mirror [app/globals.css](app/globals.css) and [app/layout.tsx](app/layout.tsx). All interactive chrome respects `basePath: '/todo'` and role-based permissions (`owner` / `editor` / `viewer`).

## Colors
The workspace supports **three first-class surface materials** switched via a circular View Transition reveal (`Shift+T` or the TopBar popover):

- **Obsidian (default dark):**
  - Canvas `#0B0B0A` (`obsidian-canvas`), cards `#131312` (`obsidian-surface`), raised controls `#1C1C1A` (`obsidian-raised`), recessed wells `#0E0E0D` (`obsidian-recessed`), floating dock `#151513` (`obsidian-dock`).
  - Ink `#EFEFEB`, muted `#96968E`, dim `#85857D`, borders `#282825` / `#3A3A35`.
  - Signature accent **Terracotta** `#F0784B` (dark ink `#111110` on top for strong contrast). Break/done accent **Sage** `#68B68A`; danger `#F0605D`.
- **Warm Paper (light):**
  - Architectural warm cream canvas `#F5F4EE`, crisp `#FFFFFF` cards, `#EAE8E0` raised controls, `#D9D7CD` / `#C2C0B5` hairlines.
  - Ink `#161614`, muted `#5C5C55`, dim `#66665F`, burnt Terracotta accent `#B23A10` (`#FFFFFF` text on accent).
  - Curated Warm Paper swatches & shared semantic dots: terracotta `#B84318`, cobalt `#2F62C4` (`In progress`), sage `#2E7D52` (`Done`), ochre `#946200` (`Medium` priority only), plum `#7E4FAE`, slate `#5A6776` (`Backlog` & `Low` priority), priority-high `#C0302E`.
- **E-Ink Mono (high-contrast monochrome):**
  - Paper `#F8F8F8`, surface `#FFFFFF`, stark ink borders `#1A1A1A` / `#0D0D0D`, pure ink `#0B0B0B`.
  - Chromatic washes, specular bevels, pointer spotlights, and tile tilt are all disabled.
- **Semantic status & priority separation:** Column `Todo` dots use neutral gray across all three themes (`#96968E` Obsidian, `#66665F` Warm Paper, `#5A5A5A` E-Ink Mono) so **amber/ochre is reserved exclusively for Medium priority**. Priority is never conveyed by color alone—every priority indicator pairs `<SignalLow | SignalMedium | SignalHigh>` icons with an explicit text label (`Low` / `Medium` / `High`).
- **Per-board accents:** 6 curated swatches (`terracotta`, `cobalt`, `sage`, `ochre`, `plum`, `slate`) tint only the active board dot, ambient wash, active indicator, and progress hairline—never overriding core neutral chrome.
- **Blue-palette alternate (optional):** If the workspace ever shifts from Terracotta to a cyan/blue identity, pair dark tile `#0E0E0D` with bright cyan `#59DDFD` (`alt-cyan-tile-accent`) for crisp contrast on dark surfaces.

## Typography
Strictly **two self-hosted variable/web families** loaded on `<html>` (`geistSans.variable`, `monaspaceNeon.variable`):

- **Geist (`--font-sans`):** All readable prose, task titles, page headings (`Boards`, `Today`), checklist items, form labels, and buttons (`400` / `500` / `600`).
- **Monaspace Neon (`--font-mono` & `--font-mono-display`, `28.8 KB` variable `.woff2`):** Unmistakably monospace technical voice with consistent diagonal-slash `0`s and tabular numerals (`tabular-nums`). Used for the `lab / todo` wordmark, eyebrows (`10px`, `0.14em` tracking), timestamps, `BRD-01` / `EOD-` serials, column counts, `SLOTS` meters, keycaps, thermal receipts, and the Tunnel Vision `<Odometer>` radial dial.
- **Vector keycap glyphs:** Special return glyphs (`↵`) inside `<Kbd>` render as a centered Lucide `CornerDownLeft` vector icon rather than falling back to OS symbol fonts.

## Layout
- **Top Bar:** Fixed `50px` height (`spacing.topbar`), single-row contextual chrome (brand wordmark + board switcher on left; search trigger, material popover, and account menu on right). Includes a `2px` board-completion hairline pulsing via `scaleX` at `100%`.
- **Canvas background:** Single uniform `20px × 20px` radial dot-grid (`dot-grid`) with no overlapping crosshairs or banding.
- **Primary routes:**
  - `/todo` — Compact 3-column Boards Dashboard (`BRD-01` serials, `%` `<RollNumber>`, access chip, focus total).
  - `/todo/today` — Balanced `55/45` desktop split (`minmax(0,1.15fr) minmax(380px,0.85fr)`) pairing Today's task queue + `SLOTS 0/3` meter beside the bounded `08:00–20:00` Day Runway (dedicated left timestamp gutter; bottom clearance `pb-28` above the dock).
  - `/todo/boards/[id]` — Horizontal Kanban columns (trailing scroll room, gliding `J/K/H/L` cursor frame, zero phantom horizontal scrollbar when columns fit) and toggleable List view.
  - `/todo/login`, `/todo/admin/users` — Centered card surfaces capped at `368px–440px`.
- **Persistent overlays (`z`-layering):** TopBar `z-30` → Task Drawer above Dock → Floating Focus Dock → Command Lens / Triage Deck / Shutdown Ritual `z-[80]` (solid blurred scrim `bg-canvas/94 backdrop-blur-md` so nothing bleeds through) → Off-the-Clock `z-[84]`.

## Elevation & Depth
- **Obsidian:** Depth comes from tonal stepping (`#0B0B0A` → `#131312` → `#1C1C1A`), `1px` crisp hairlines (`#282825`), top specular inset highlights (`inset 0 1px 0 rgba(255,255,255,0.075)`), and deep soft shadows only on floating overlays/dock/dragged cards.
- **Warm Paper:** Subtle white specular highlight (`rgba(255,255,255,0.95)`) and gentle warm drop shadows on elevated menus and the dock.
- **E-Ink Mono:** Zero soft blur shadows or specular bevels—uses stark `1px` ink borders and crisp hard-offset print shadows (`4px 4px 0 rgba(11,11,11,0.9)`).

## Shapes
- **Architectural small radii:** `4px` (`checklist-badge`), `5px` (`keycap`), `8px` (`input-field`, dashboard tiles), `10px` (`card-surface`, buttons), `14px` (`dialog-surface`, auth cards), `9999px` (focus dock pills, status dots, preset toggles).
- **Thermal artifacts:** Session Ticket toasts and Shutdown Receipts use perforated zigzag top/bottom tear edges (`ticket-perforated-both`) with negative-inset `clip-path` feed animations so teeth never clip.

## Components
- **Buttons:** `36px` (`md`) and `32px` (`sm`), `10px` radius, `13px/500` Geist label, crisp press scale (`0.992`). Variants: `primary` (accent fill), `outline` (`1px` border on surface), `ghost`, `danger`, `danger-ghost`.
- **Inputs (`.field`):** `36px` height, `8px` radius, canvas recessed background, `1px` border transitioning to `accent` + soft `3px` halo on focus.
- **Keycaps (`<Kbd>`):** `20px` height, `5px` radius, raised fill, `12px` Monaspace Neon; `'↵'` renders as crisp vector `CornerDownLeft`.
- **Focus Dial & Dock:** Recessed 60-tick radial dial with lit elapsed ticks, orbiting indicator bead, subtle breathing halo while running, rolling `<Odometer>` clock digits, `TE-SYNTH` 3-fader Web Audio mixer, `J` Parking Lot scratchpad, and cross-blur dock morph.
- **Brand Mark & Favicon (Option 3 Hybrid):**
  - **In-app mark & iOS home-screen icon (`D · Slash Aperture`):** [components/workspace/brand-mark.tsx](components/workspace/brand-mark.tsx) renders twin chamfered brackets framing a `1:3` diagonal slash (`18.435°` off vertical), adapting via `currentColor` + `var(--accent)` across Obsidian, Warm Paper, E-Ink Mono, and per-board accents (`100/100` `svg_audit.py`). [public/apple-icon.png](public/apple-icon.png) (`180×180`) uses `D` on a solid edge-to-edge `#0E0E0D` square (no rounded corners—iOS masks it itself).
  - **Browser favicons (`E · Slash Check`):** [public/icon.svg](public/icon.svg), [public/icon-dark-32x32.png](public/icon-dark-32x32.png), [public/icon-light-32x32.png](public/icon-light-32x32.png), and the idle phase favicon in [lib/workspace/browser-notify.ts](lib/workspace/browser-notify.ts) all use the two-tone terracotta `Slash Check`, with its long stroke matched precisely to `D`'s `1:3` slash slope (`(128, 196) → (174, 58)`) for maximum tab-bar legibility at `16px`.
- **Motion discipline:** GPU-composited (`transform`, `opacity`, `clip-path`) only; enter-only route settle (`130ms`, `y: 6 -> 0`, no `AnimatePresence mode="wait"`); board-switch-only `18ms` card stagger; whisper-subtle `±1.2deg` dashboard tile tilt; architectural 8-tick radial checkbox burst (no confetti); pointer dot-grid spotlight strictly limited to Login, Off-the-Clock, and Tunnel Vision. All decorative effects suppress cleanly in E-Ink Mono, coarse pointers, and `prefers-reduced-motion: reduce`.

## Do's and Don'ts
- **Do** route every color and font through CSS custom properties declared in `app/globals.css` so Obsidian, Warm Paper, and E-Ink Mono stay in parity.
- **Do** reserve `Monaspace Neon` for structured readouts, serials, eyebrows, timers, keycaps, and the brand wordmark—keep prose and task titles in `Geist`.
- **Do** keep `tabular-nums` on every counter, timestamp, column badge, and timer readout.
- **Do** reserve amber/ochre strictly for **Medium** priority; keep `Todo` column status dots neutral gray in every theme.
- **Do** always pair priority color with a distinct icon (`SignalLow` / `SignalMedium` / `SignalHigh`) and visible text label (`Low` / `Medium` / `High`)—never communicate priority by color alone.
- **Do** enforce viewer read-only states strictly in UI (hide mutating buttons, drag handles, rollover actions, and schedule edits).
- **Do** honor `prefers-reduced-motion: reduce`, E-Ink Mono flatness, and `document.hidden` + `silent: audioEnabled` browser notification rules.
- **Don't** add confetti, rainbow/purple gradients, fake seed history, or overlapping crosshair dot-grids.
- **Don't** re-trigger Kanban card entrance stagger on task add, drag, or ETag focus refresh.
- **Don't** animate `width`, `height`, `top`, or `left`—use `transform: scaleX/scaleY` and `opacity`.
- **Don't** ship raw OS symbol fallbacks like `↵` inside `<Kbd>` when a crisp Lucide vector icon works at `0 KB` overhead.
- **Don't** store literal hex overrides inside components; use semantic classes (`bg-surface`, `text-ink`, `border-line`, `text-accent`).
