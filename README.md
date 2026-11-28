# SimPresenter

Owned and published by **IAKTECH**. © 2026 IAKTECH. All rights reserved.

Desktop presentation app for live services: an operator control window drives an **audience output** (projector), a **stage display** (confidence monitor) and an **LED wall**, with songs, scripture, presentations, media, timers, cameras and NDI, plus phones and tablets over the church network. See [PLAN.md](PLAN.md) for the original roadmap.

## Run / build

```powershell
npm install
npm run setup:electron   # downloads the Electron binary (npm 12 skips install scripts)
npm run setup:speech     # downloads the speech model for Listen (about 110 MB, checked by SHA-256; npm run dist also does this)
npm run dev              # development, restarts on code changes
npm run dist             # Windows installer → dist\SimPresenter-Setup-<version>.exe
```

The app icon is drawn in `build/icon.svg`; after changing it, run `node_modules\electron\dist\electron.exe scripts/make-icon.cjs` to regenerate `build/icon.ico`.

Production build details: the installed app has no menu (so Ctrl+R / developer tools can't disturb a service), reloads any window whose page crashes or freezes, opens `.stageservice` files double-clicked in Explorer (asking before it replaces an open service), and its Electron binary is locked down with fuses (it can't be used as a general Node.js runtime). For testing, `SIMPRESENTER_DATA=<folder>` runs it on another data folder.

The installer isn't code-signed yet, so Windows SmartScreen will warn on other PCs, and PCs with Smart App Control on will block it. Publish through the Microsoft Store (MSIX, signed by Microsoft) or sign it (Azure Trusted Signing or an OV certificate) before handing it out.

## Features

### Running a service

| Feature | What it does |
|---|---|
| **Service list** | Songs, scripture, text, pictures and presentations in order. New / Open / Save / Save as `.stageservice` files (Ctrl+O, Ctrl+S, Ctrl+Shift+S); double-click one in Explorer to open it. The whole show also saves itself continuously, with a backup copy. |
| **Library** | Reusable songs and items: "Save to library" on any item, "+ Service" to reuse it in any service. |
| **Keys and clickers** | → ↓ Space Page Down next slide, ← ↑ Page Up previous, F1 / F2 / F3 clear text / background / all, Esc black screen. Presentation clickers work too. |
| **Welcome tour** | Opens the first time: pick the audience / stage / LED screens, import EasyWorship songs, Bibles, presentations and media, learn the keys, and connect phones (QR code + PIN). Skip any time; Settings → About → **Show the welcome tour** brings it back. |

### Songs

| Feature | What it does |
|---|---|
| **EasyWorship import** | Library → Import EasyWorship… and pick the profile folder (e.g. "calvary media"; it needs `Songs.db` and `SongWords.db` under `v6.1\Databases\Data`). Songs and hymnals go into a song database. Chapters titled like "Psa 23 Twi" become the **TWI** translation in the Bible tab, with Twi book names. |
| **Songs tab** | Works like EasyWorship. Type `PTH12`, `peh 5`, `PH` (whole hymnal in order) or title/lyric words; ↑/↓ pick, **Enter** or double-click puts the song live, click a slide to put that slide live. After going live, ←/→/Space/clicker move through the song, and typing anywhere starts a new search. Going live reuses one song item; "+ Service" adds a planned song as its own item. |
| **New and edited songs** | Songs tab → **+ New song**: type or paste the title, words and credits (writer, copyright, CCLI), add `[Verse]`, `[Chorus]`, `[Bridge]`… headings with one click, and watch the slides build as you type. **✎ Edit** changes any song, including imported ones; fixing the song that's on screen updates the screen straight away. Ctrl+S saves, **Save & go live** saves and shows it, **Delete song…** removes it. Songs you add or change are kept when EasyWorship is imported again. |
| **Song sections** | `[Verse 1]`, `[Chorus]` headings make sections; arrangement like `V1 C V2 C B C`; credits line. |

### Bible

| Feature | What it does |
|---|---|
| **Bible tab** | Works like EasyWorship. Type `jn 3 16`, `1 cor 13:4-7`, `ps 23` and the chapter opens as you type with those verses selected; **Enter** puts them live. Click a verse to select it, Shift+click (or Shift+↑/↓) for a range, double-click to put it live. **Next verse / Previous verse** step through the chapter (into the next chapter at the end). Going live reuses one scripture item; "+ Service" adds a planned reading. Words that aren't a reference search the text on Enter. |
| **Slides** | Verses per slide (auto / 1 / 2 / 3), verse numbers, reference footer. |
| **Translations** | KJV and ASV built in; import more (Zefania XML or JSON). |
| **🎙 Listen for verses** | Listens to the preacher and picks out references as they are said, like "John chapter three verse sixteen", "First Corinthians thirteen four to seven", or "drop down to verse thirty one" after a reference. It uses an offline speech model on this computer (Moonshine, through sherpa-onnx): no internet, no account, nothing recorded or sent anywhere. It copes with room microphones and echo. A reference shows up about a second after it is said, without waiting for the preacher to pause. Heard verses appear as buttons; click one to put it live on the audience, stage, LED and NDI outputs. **Auto go live** puts a verse live by itself once two readings agree. Whole chapters, a lone "verse 6" that relies on an earlier sentence, and unclear readings always wait for a click. Every reference is checked against the Bible, so numbers in ordinary speech don't become verses. Choose the input (a laptop or USB mic, the mixer's USB interface, line-in…) or leave it on "Windows default input"; a level meter shows it hears something. |

### Presentations

| Feature | What it does |
|---|---|
| **Presentations tab** | Before Settings. Import PowerPoint (pptx, ppt, pptm, pps/ppsx, templates, OpenDocument .odp — uses the installed PowerPoint and brings the **speaker notes** along) or **PDF** (Windows' own PDF renderer, no other program needed; good for Keynote / Google Slides / Canva exports). Import with the button or drop files on the tab. |
| **Service only when shown** | An imported presentation waits in the Presentations tab and joins the service only when one of its slides is put on screen. Imports are kept for later services. |
| **🎤 Presenter view** | On any item: what's on screen now, the next slide, speaker notes (A− / A+), slide number, clock and a running time (pause / reset), big Previous / Next and Black buttons, and a strip of all slides. The usual keys and clickers keep working. |
| **Pictures as slides** | Any set of photos as a slideshow item. |

### Media

| Feature | What it does |
|---|---|
| **Media library** | Images and videos for the audience screen and LED wall. Add them with the button or drop any number of files from Explorer onto the library. |
| **Media preview** | Click a picture or video (or ⤢ on a background thumbnail) for a big preview: play and scrub videos (sound starts muted), ← → to step through the library, and send it ▶ Audience or ▶ LED from there. Works with the keyboard too. |
| **📱 Files from phones** | Media / LED tab → **From phones**: scan the QR code (or open `http://<computer>:<port>/upload`) on a phone on the same Wi-Fi, enter the PIN, and send photos, videos, PowerPoint / PDF files or any other file (up to 8 GB each; big videos stream straight to disk). Pictures and videos join the media library, presentations the Presentations tab, and everything is saved in `Documents\SimPresenter\From phones`. |

### Audience screen

| Feature | What it does |
|---|---|
| **Backgrounds** | A colour, a **gradient** (7 ready-made, or your own two colours and a direction), an image, a video (synced, loop, sound), a camera / capture card, or an NDI source. |
| **Text style** | Font, size, colour, position (including lower third), shadow, uppercase, footer, and saved "looks". |
| **Transitions** | Cut, fade, zoom, slide. |

### Stage display

| Feature | What it does |
|---|---|
| **Layout editor** | Drag-and-drop blocks: clock, timer, current / next slide, stage message, item title, black / cleared warning, video time left, **speaker notes**. |
| **Presets** | Speaker, Worship, Timer only, Video countdown, **Presenter (slides + notes)**. |
| **Stage messages** | Can include `{timer}` and fill the whole screen. |

### Timers

| Feature | What it does |
|---|---|
| **Kinds** | Countdown, countdown to a time of day, count-up; warning colour, ±1 min. |
| **Behaviour** | Countdowns stop at 0:00 (shown in red) and never go negative. The timer on stage can fill the whole stage screen (⛶ Full screen next to "On stage"); a stage message then shows as a strip under it. |

### LED wall

| Feature | What it does |
|---|---|
| **Own output** | Separate output at the wall's own resolution: images, videos (play / pause / loop / volume) or an NDI source. |
| **Show slide text** | Puts the live scripture or song text over the wall; picture slides stay off so they don't cover it. |

### Livestream lower third

| Feature | What it does |
|---|---|
| **Lower third** | Settings → Livestream lower third: live scripture (or any text) on a transparent 1920×1080 picture. Send it as the NDI source "SimPresenter - Lower Third" (key + fill), to a screen or window, or to OBS via `/lower`. Quick on/off in the Bible tab. |
| **Bar styles** | **Solid**, **gradient** (two colours and a direction, or fade out to the right) or **no bar** (text only, with a shadow). Colours, see-through amount, size, position, reference line. |

### NDI

| Feature | What it does |
|---|---|
| **Send** | Uses the installed NDI 6 Runtime (from NDI Tools) in a separate helper process. Send the audience, stage, LED and lower-third outputs as NDI sources with the **NDI** button next to each one in the top bar (or Settings → NDI); this works even when that output is Off on screen. |
| **Audience NDI** | Sent **with its background** (colour, gradient, picture, video…) like the screen, or as text only on a transparent picture for key + fill (Settings → NDI → Audience NDI). SimPresenter's own NDI outputs are sent without sound. |
| **Receive** | Media / LED tab → **NDI sources** (vMix, OBS, NDI cameras, another computer), then ▶ Audience (full-screen background, slide text on top) or ▶ LED. The audience and the LED wall can show different sources at once, each with its own **Sound** on/off and volume (off by default, so a source the sound desk already gets doesn't play twice). |

### Network (phones and tablets)

| Address | What it does |
|---|---|
| `/remote` | Phone remote (PIN): next / previous, jump to items, black / clear, timers, stage message, lower third on/off. Links to Send files. |
| `/stage` | The stage display in any browser (tablet, TV). |
| `/audience?alpha=1` | Audience output as an OBS browser source with a transparent background. |
| `/upload` | Send photos, videos and files from phones (PIN). |

Settings → Network: off by default, with a changeable port and PIN. The first time, allow SimPresenter through the Windows firewall on private networks.

### Screens and settings

| Feature | What it does |
|---|---|
| **Screens** | Pick the Audience, Stage and LED screens in the top bar: Off, a window, or any connected display; **Identify screens** shows a number on each. |
| **Control window** | Fits from 1100×680 up to full HD. |
| **Data** | One database for songs, Bibles and services, with backup and "show data folder". |
| **About** | Version, © 2026 IAKTECH, and the welcome tour button. |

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
                 presentation import (PowerPoint, PDF), LAN server + phone uploads, NDI manager + ndiWorker,
                 Listen: speech.ts + listenWorker (helper process) + verseEar (voice detection) + verseFinder
src/preload/     window.stage bridge (contextIsolation, sandboxed)
src/shared/      types, slides/songs, timers, Bible references, spoken references, stage layout presets
src/renderer/    control.html, audience.html, stage.html, led.html, lower.html, lan.html + React code
resources/bibles KJV and ASV (public domain, from scrollmapper/bible_databases; see scripts/build-bibles.mjs)
resources/speech Speech model for Listen (not in git: npm run setup:speech; licences in NOTICE.txt)
```

## Notes
- Imported slide pictures and `errors.log` stay as files next to the database.
- Files from phones are saved in `Documents\SimPresenter\From phones` and stay there after the app closes.
- Cameras show as a placeholder in the control-window preview, because some capture cards allow only one user at a time.
