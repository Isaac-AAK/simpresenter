# SimPresenter — Plan

A Windows desktop presentation app for church/live events (in the spirit of ProPresenter, but our own design): an operator control window drives an **audience output** (projector/TV) and a **stage display** (confidence monitor for the speaker), with timers, Bible scripture, and video sources.

---

## 1. Tech stack (recommended)

| Concern | Choice | Why |
|---|---|---|
| Shell | **Electron** + TypeScript | Node is already installed (v26). Multiple windows on multiple monitors is first-class (`screen` API, frameless fullscreen windows). Chromium plays video and reads webcams/capture cards natively. |
| UI | **React** + Vite (`electron-vite` template) | Fast dev loop; the same components render in the control window and the output windows. |
| State | **Zustand** in each window, authoritative copy in the **main process** | One source of truth; windows send actions over IPC and receive state snapshots. |
| Storage | **SQLite** (`better-sqlite3`) + FTS5 | Bible text and search, media library, settings. Playlists saved as JSON files you can back up. |
| LAN access (phase 3) | Small HTTP + WebSocket server in main (`fastify` + `ws`) | Show the stage display on any tablet/TV browser; control from a phone. |
| NDI | **`ndi-bridge`**: a separate .NET 8 helper program using the official NDI SDK | NDI is central to the setup. .NET has the best NDI support, and a separate process can't crash the show. |
| Frame transport | Shared memory between `ndi-bridge` and Electron + a tiny C++ Node addon (`shm-frames`) to read/write it | Full 1080p60 frames (~500 MB/s) are too heavy for IPC or WebSockets. |
| Packaging | `electron-builder` → Windows installer (bundles `ndi-bridge.exe`) | |

**Hybrid design:** Electron does the interface, slides, timers, Bible and file video. `ndi-bridge` does everything NDI. They talk over a named pipe for commands and shared memory for video frames.

Tools to install: **.NET 8 SDK**, **Visual Studio Build Tools (C++ workload)** for the Node addon, **NDI SDK** (free, from ndi.video) and **NDI Tools** (for testing).

Alternatives considered: Tauri (needs Rust, less mature multi-window support), pure .NET (best NDI, but slower UI work and no free browser stage display), and an NDI Node addon inside Electron (fewer parts, but an NDI crash would take down the app).

---

## 2. Architecture

```
┌──────────────────────── Main process (Node) ────────────────────────┐
│  Show state (single source of truth)                                │
│   • live item / slide index   • timers   • stage message            │
│   • layers: background (video/image) · text · overlay · messages    │
│  Services: Bible DB · Media library · Display manager · Timer clock │
│  (later) LAN server: HTTP + WebSocket                               │
└───────────┬──────────────────────┬──────────────────────┬───────────┘
            │ IPC (state + actions)│                      │
   ┌────────▼────────┐   ┌─────────▼────────┐   ┌─────────▼────────┐
   │ Control window  │   │ Audience output  │   │ Stage display    │
   │ (operator UI)   │   │ fullscreen on    │   │ fullscreen on    │
   │ on laptop screen│   │ projector        │   │ confidence mon.  │
   └─────────────────┘   └──────────────────┘   └──────────────────┘
```

Key rules:
- **Outputs are dumb renderers.** They only draw the state they're given. All logic lives in main + control window. This makes the LAN/browser version later almost free.
- **Timers send target timestamps, not ticks.** Main sends `{ mode, endsAt, pausedRemaining }`; each output computes the display locally every animation frame. No drift, no IPC flooding.
- **Display manager** lists monitors (`screen.getAllDisplays()`), remembers which output goes to which monitor (by display ID + resolution), and re-places windows when a monitor is plugged in or out.
- **Video plays in the output window itself**, not streamed from the control window. The control window shows a muted thumbnail preview. Play/pause/seek are commands synced over IPC.

### 2.1 NDI hybrid (`ndi-bridge`)

```
                         named pipe (JSON commands/status)
 Electron main ◄──────────────────────────────────────────► ndi-bridge.exe (.NET 8)
      │  starts / restarts the helper                           │  NDI SDK
      │                                                         │   • find sources on the network
 ┌────┴──────────── shared memory (frame ring buffers) ─────────┤   • receive NDI cameras
 │                                                              │   • send NDI outputs
 │ NDI IN:  bridge writes frames ──► output window preload       │
 │          reads them (shm-frames addon) ──► WebGL texture      │
 │          = a "Live source" on the background layer            │
 │                                                              │
 │ NDI OUT: hidden offscreen window renders Audience/Stage       │
 │          at 1080p ──► paint frames ──► shared memory ──►      │
 │          bridge sends them as NDI "StageApp Audience" etc.    │
 └──────────────────────────────────────────────────────────────┘
```

- **Commands over the named pipe:** `listSources`, `receive {source, slot}`, `stopReceive`, `startSend {name, width, height, fps, alpha}`, `stopSend`; status events: sources found, connected/lost, frame rate, dropped frames.
- **Shared memory:** one ring buffer per stream (3 frames), each with a small header (width, height, stride, format, timestamp, frame counter). Readers poll the counter each animation frame, so there are no locks in the render path.
- **NDI input** is drawn with WebGL from BGRA/UYVY frames (convert UYVY in a shader). Audio from NDI sources is played by the bridge to a chosen audio device (simpler than piping audio into Chromium).
- **NDI output** uses Electron offscreen rendering. Transparent background is supported, so lower thirds and scripture can go out **with alpha** to vMix/OBS/streaming as a key+fill overlay.
- **Fail-safe:** if the bridge crashes, Electron shows "NDI offline" in the control window, restarts it, and the projector and stage keep running. Without the bridge installed, the app still works (NDI features just greyed out).
- **No-code shortcut for early testing:** NDI Tools' free "NDI Webcam Input" turns an NDI source into a webcam, so it works through the normal webcam path before the bridge exists.
- **Licensing:** NDI SDK is free to use, but the app must follow NDI's branding/attribution rules and users need the NDI Runtime installed (the installer can link to it).

---

## 3. Features

### 3.1 Control window (operator)
- Left: Library (Bible, media, saved presentations) · Center: current item's slides as a grid · Right: Playlist for the service.
- Bottom: live preview of Audience and Stage outputs + timer controls.
- Keyboard: ←/→ next/prev slide, `F1` clear text, `F2` clear background, `F3` clear all, `Esc` black screen.
- "Logo/Blank" panic button.

### 3.2 Audience output
- Layer stack (bottom → top): **Background** (color/image/video/live camera) → **Slide text** → **Overlay** (lower third, logo) → **Announcement message**.
- Text themes: font, size, shadow/outline, alignment, safe margins; auto-shrink text to fit.
- Cut and fade transitions (configurable duration).

### 3.3 Stage display (confidence monitor)
- Layout editor with blocks you can place: **current slide**, **next slide**, **clock**, **timer(s)**, **stage message**, **video countdown** (time left in playing video), **scripture reference**.
- Ships with 3 presets: "Speaker" (big timer + current/next), "Worship" (current/next lyrics, clock), "Timer only".
- Stage message: operator types "Wrap up 2 min" → appears/flashes on stage only, never on audience.

### 3.4 Timers
- Types: **countdown** (e.g. 30:00 sermon), **countdown to time of day** (service starts 10:00), **count-up/stopwatch**, **clock**.
- Multiple named timers; start/pause/reset/add ±1 min while live.
- Thresholds: color goes yellow at N minutes left, red at 0, then counts **overtime** (`-02:15`) in red, optional flash.
- Option to show a timer on the audience too (pre-service countdown).

### 3.5 Bible
- **Translations:** bundle public-domain ones (**KJV, WEB, ASV**). Copyrighted ones (NIV, ESV, NKJV, etc.) need a license from the publisher — we support *importing* a user-supplied file (Zefania XML / OSIS / simple JSON/CSV) rather than shipping them.
- Schema: `translations`, `books` (id, name, abbreviations), `verses` (translation, book, chapter, verse, text) + FTS5 table for keyword search.
- **Quick reference box:** type `jn 3 16-18`, `1 cor 13:4`, `ps 23` → parser resolves book abbreviations and ranges.
- Keyword search: "love is patient" → results list.
- **Slide generation:** one verse per slide, or auto-split by length so text fits the theme; reference shown as footer (`John 3:16 (KJV)`).
- Side-by-side second translation (optional, later).
- Stage display shows the reference plus the next verse.

### 3.6 Video & media sources
| Source | How | Phase |
|---|---|---|
| Video files (MP4/H.264, WebM, MOV H.264) | HTML5 `<video>` in output window; loop, play-once, fade in/out, volume, audio device selection (`setSinkId`) | 2 |
| Images | Background or full slide | 1 |
| Webcam / USB capture card (HDMI capture) | `navigator.mediaDevices.getUserMedia` — appears as a "Live source" | 2 |
| NDI input via NDI Webcam Input (no code, testing) | Shows up as a webcam | 2 |
| **NDI input** (cameras, other computers, vMix/OBS) | `ndi-bridge` → shared memory → WebGL | 3 |
| **NDI output** (Audience and Stage, with alpha) | Offscreen render → shared memory → `ndi-bridge` | 3 |
| Screen/window capture | Electron `desktopCapturer` | 3 |
| YouTube/online video | Download to library first; streaming embeds are unreliable live | — |

Notes: HEVC/H.265 and ProRes won't reliably play in Chromium — we can offer an "optimize for playback" convert via FFmpeg later.

### 3.7 Later additions
- Songs/lyrics editor (verse/chorus/bridge groups, arrangements), CCLI number field.
- Import PowerPoint as images.
- LAN: stage display in any browser, phone remote control, OBS-friendly output URL.
- Recurring service templates.

---

## 4. Project structure

```
stage_app/
  src/
    main/                 # Electron main process
      index.ts            # app lifecycle, window creation
      displays.ts         # monitor detection + output placement
      state/              # show state store, actions, IPC handlers
      services/
        bible/            # db, reference parser, search, slide splitter
        media/            # library, thumbnails
        timers.ts
        ndi/              # starts/watches ndi-bridge, named-pipe client
    preload/index.ts      # safe IPC bridge (contextIsolation on)
    preload/output.ts     # output windows: reads NDI frames via shm-frames
    renderer/
      control/            # operator UI
      audience/           # audience output renderer
      stage/              # stage display renderer + layouts
      shared/             # Slide renderer, Timer, theme, types
  native/shm-frames/      # small C++ Node addon: shared-memory ring buffers
  ndi-bridge/             # .NET 8 console app (NDI SDK), shipped as ndi-bridge.exe
  resources/bibles/       # KJV/WEB/ASV source files → built into SQLite
  PLAN.md
```

---

## 5. Milestones

**Phase 1 — Skeleton & outputs (MVP foundation)**
1. Scaffold electron-vite + React + TS; lint/format.
2. Display manager: pick a monitor for Audience and Stage; fullscreen frameless windows; "identify screens" overlay.
3. Shared state in main + IPC sync; simple text slides; next/prev, clear, black.
4. Image backgrounds; basic theme.
✅ Done when: typing slides in control appears live on a second monitor.

**Phase 2 — Timers, stage display, Bible, video**
5. Timer engine (countdown / to-time / count-up, overtime, thresholds).
6. Stage display with 3 preset layouts + stage message.
7. Bible: import KJV/WEB/ASV into SQLite, reference parser (with tests), search, verse → slides.
8. Video files on background layer with transport controls; webcam/capture-card live source.
9. Playlist (service order) saved to JSON.
✅ Done when: a full service can be run — countdown, songs as text slides, scripture, sermon timer on stage, a video clip.

**Phase 3 — NDI**
10. `ndi-bridge` (.NET 8): named-pipe protocol, find sources, receive one source, send one output.
11. `shm-frames` addon + WebGL renderer: NDI input as a live background source; source picker in the control window.
12. NDI output of Audience (and optionally Stage) via offscreen rendering, with alpha option.
13. Bridge supervision: auto-restart, "NDI offline" status, dropped-frame stats.
✅ Done when: an NDI camera shows live on the projector behind scripture, and OBS/vMix receives the audience output over NDI with a transparent background.

> Spike early: during Phase 1, build a throwaway test (bridge sends a test pattern → shared memory → Electron WebGL at 1080p60) to prove the frame path before relying on it.

**Phase 4 — Polish**
14. Stage layout editor (drag blocks), transitions, themes editor.
15. LAN server: browser stage display + phone remote.
16. Installer bundling `ndi-bridge.exe`, auto-save/crash recovery, settings backup.

**Phase 5 — Optional**
17. Songs library, PowerPoint import, screen capture, multiple NDI inputs/outputs.

---

## 6. Open questions
- How many outputs at most? (Assumed: 1 audience + 1 stage, design allows more.)
- Which Bible translations does your church use? If copyrighted, do you have a license/file?
- Do you need lyrics/songs early (phase 2) or is it mostly scripture + timer + video?
- Capture hardware in use (USB capture card, NDI cameras, etc.)?
- NDI: how many NDI cameras/sources at once, and do they use full NDI or NDI|HX? Where does the NDI output go (OBS, vMix, a streaming PC)? Do you need it with transparency?
