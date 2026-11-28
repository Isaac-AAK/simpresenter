# SimPresenter

Owned and published by **IAKTECH**. © 2026 IAKTECH. All rights reserved.

Desktop presentation app for live services: an operator control window drives an **audience output** (projector), a **stage display** (confidence monitor) and an **LED wall**, with timers, scripture, songs, video, cameras and NDI. See [PLAN.md](PLAN.md) for the original roadmap.

## Run / build

```powershell
npm install
npm run setup:electron   # downloads the Electron binary (npm 12 skips install scripts)
npm run dev              # development, restarts on code changes
npm run dist             # Windows installer → dist\SimPresenter-Setup-<version>.exe
```

The app icon is drawn in `build/icon.svg`; after changing it, run `node_modules\electron\dist\electron.exe scripts/make-icon.cjs` to regenerate `build/icon.ico`.

Production build details: the installed app has no menu (so Ctrl+R / developer tools can't disturb a service), reloads any window whose page crashes or freezes, opens `.stageservice` files double-clicked in Explorer (asking before it replaces an open service), and its Electron binary is locked down with fuses (it can't be used as a general Node.js runtime). For testing, `SIMPRESENTER_DATA=<folder>` runs it on another data folder.

The installer isn't code-signed yet, so Windows SmartScreen will warn on other PCs, and PCs with Smart App Control on will block it. Get a code-signing certificate before handing it out.

## Features

| Area | What it does |
|---|---|
| **Service** | Items in order; New / Open / Save / Save as (`.stageservice` files, Ctrl+O / Ctrl+S). The whole show also saves itself continuously, with a backup copy. |
| **Library** | Reusable songs and items. "Save to library" on any item; "+ Service" to reuse. |
| **EasyWorship import** | Library → Import EasyWorship… and pick the profile folder (e.g. "calvary media"; it needs `Songs.db` and `SongWords.db` under `v6.1\Databases\Data`). Songs go into a song database searched like EasyWorship: `PTH12`, `PEH 1`, `PH` (whole hymnal in order), or words from the title/lyrics; Enter adds the top match to the service. Chapters titled like "Psa 23 Twi" become the **TWI** translation in the Bible tab, with Twi book names. |
| **Songs tab** | Works like EasyWorship. Type `PTH12`, `peh 5`, `PH` (whole hymnal) or title/lyric words; ↑/↓ pick, **Enter** or double-click puts the song live, click a slide to put that slide live. After going live, ←/→/Space/clicker move through the song, and typing a letter or number anywhere starts a new search (the Bible tab works the same way). Going live reuses one song item; "+ Service" adds a planned song as its own item. |
| **Songs** | `[Verse 1]`, `[Chorus]` headings make sections; arrangement like `V1 C V2 C B C`; credits line. |
| **Bible** | Works like EasyWorship. Type `jn 3 16`, `1 cor 13:4-7`, `ps 23` and the chapter opens as you type with those verses selected; **Enter** puts them live. Click a verse to select it, Shift+click (or Shift+↑/↓ in the chapter) for a range, double-click to put it live; click a preview slide to put that slide live. **Next verse / Previous verse** step through the chapter (into the next chapter at the end). Going live reuses one scripture item, so the service doesn't fill up; "+ Service" adds a planned reading as its own item. Words that aren't a reference search the text on Enter. Verses per slide (auto/1/2/3), verse numbers, reference footer. KJV and ASV built in; import more (Zefania XML or JSON). |
| **Listen for verses** | Bible tab → **🎙 Listen**: SimPresenter listens to the preacher through Windows' default microphone and picks out references like “John chapter three verse sixteen” or “First Corinthians thirteen four to seven” (also “verse seventeen” after a reference). It uses the speech recogniser built into Windows (English US): offline, no account, nothing recorded. Heard verses appear as buttons; click one to put it live on the audience, stage, LED (with slide text on) and NDI outputs. **Auto go live** puts clearly heard verses live by itself; unsure ones (dashed) and whole chapters always wait for a click. Every reference is checked against the Bible, so numbers in ordinary speech (“twenty twenty-six”) don't become verses. Pick what to listen to in the input list next to Listen (the preacher's mic, the mixer's USB interface or line-in…), or leave it on “Windows default input”. A chosen input is captured by the control window and streamed to the recogniser; the level meter shows it hears something. |
| **Pictures / presentations** | Add pictures as slides, or import a presentation: PowerPoint (pptx, ppt, pps/ppsx, templates, OpenDocument .odp — uses the installed PowerPoint, and brings the **speaker notes** along) or **PDF** (Windows' own PDF renderer, no other program needed; good for Keynote / Google Slides / Canva exports). |
| **Presenter view** | 🎤 Presenter view on any item: what's on screen now, the next slide, speaker notes (A−/A+), slide number, clock and a running time (pause / reset), big Previous / Next buttons and a slide strip. The usual keys and clickers keep working. The stage display can show the notes too (**Speaker notes** block, or the **Presenter (slides + notes)** layout). |
| **Files from phones** | Media / LED tab → **📱 From phones**: scan the QR code (or open `http://<computer>:<port>/upload`) on a phone on the same Wi-Fi, enter the PIN, and send photos, videos, PowerPoint / PDF files or any other file. Pictures and videos join the media library, presentations the Presentations tab, and everything is saved in DocumentsSimPresenterFrom phones. Big videos stream straight to disk (up to 8 GB each). |
| **Media preview** | Click a picture or video in the Media / LED library (or ⤢ on a background thumbnail) for a big preview: play and scrub videos (sound starts muted), ← → to step through the library, and send it ▶ Audience or ▶ LED from there. Drop any number of images and videos from Explorer onto the library to add them. |
| **Audience** | Backgrounds: colour, image, video (synced, loop, sound), camera / capture card, NDI source. Text style with lower-third position, footer, transitions (cut, fade, zoom, slide), saved "looks". |
| **Welcome tour** | Opens the first time: pick the audience / stage / LED screens, import EasyWorship songs, Bibles, presentations and media, learn the keys, and connect phones (QR code + PIN). Skip any time; Settings → About → **Show the welcome tour** brings it back. |
| **Stage display** | Drag-and-drop layout editor (clock, timer, current/next slide, message, title, warnings, video time left) with presets. Messages can include `{timer}` and fill the whole screen. |
| **Timers** | Countdown, countdown to a time, count-up; warning colour, ±1 min. Countdowns stop at 0:00 (shown in red) and never go negative. The timer on stage can fill the whole stage screen (⛶ Full screen next to "On stage"); a stage message then shows as a strip under it. |
| **LED wall** | Separate output at the wall's own resolution; images, videos (play/pause/loop/volume) or an NDI source. “Show slide text” puts the live scripture or song text over it too. |
| **Network** | Settings → Network: `/stage` (stage display in any browser), `/remote` (phone remote, PIN-protected), `/audience?alpha=1` (OBS browser source). Off by default. |
| **Lower third** | Settings → Livestream lower third: live scripture (or any text) as a bar on a transparent 1920×1080 picture. Send it as the NDI source "SimPresenter - Lower Third" (key + fill), to a screen or window, or to OBS via `/lower`. Quick on/off in the Bible tab. Style: colours, see-through bar, size, position, reference line. |
| **NDI** | Uses the installed NDI 6 Runtime (from NDI Tools) in a separate helper process. Send the audience, stage and LED outputs as NDI sources with the **NDI** button next to each one in the top bar (or Settings → NDI); this works even when that output is Off on screen. The audience can have a transparent background; NDI copies play no sound (the screen output plays it); receive NDI from other apps (vMix, OBS, NDI cameras, another computer): Media / LED tab → **NDI sources**, then ▶ Audience (full-screen background, slide text on top) or ▶ LED. The audience and the LED wall can show different sources at once, each with its own Sound on/off and volume (off by default, so a source the sound desk already gets doesn't play twice); SimPresenter's own outputs are listed too, but can't be put back on themselves. |

### Keys

| Key | Action |
|---|---|
| → ↓ Space Page Down | Next slide (moves into the next item at the end) |
| ← ↑ Page Up | Previous slide |
| F1 / F2 / F3 | Clear text / background / all |
| Esc | Black screen on/off |
| Ctrl+S / Ctrl+Shift+S / Ctrl+O | Save / Save as / Open service |

## Layout

```
src/main/        Electron main: state + reducer, windows/displays, media protocol, Bible, service files,
                 PowerPoint import, LAN server, NDI manager + ndiWorker (helper process)
src/preload/     window.stage bridge (contextIsolation, sandboxed)
src/shared/      types, slides/songs, timers, Bible references, stage layout presets
src/renderer/    control.html, audience.html, stage.html, led.html, lan.html + React code
resources/bibles KJV and ASV (public domain, from scrollmapper/bible_databases; see scripts/build-bibles.mjs)
```

## Notes
- Imported slide pictures and `errors.log` stay as files next to the database.
- NDI sound: sources from other apps can play their sound on the audience screen or LED wall (Media / LED tab → NDI sources → Sound; off by default). SimPresenter's own NDI outputs are still sent without sound.
- Cameras show as a placeholder in the control-window preview, because some capture cards allow only one user at a time.
