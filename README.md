# EA75 Studio

A clean-room configurator for the EPOMAKER x AULA **EA75 Max**, written from the protocol documented in
[analysis/PROTOCOL.md](analysis/PROTOCOL.md). It runs as a local web page in Chrome or Edge and talks to the keyboard
over WebHID. No code, images or UI were taken from the maker's app.

> **Unofficial.** This project is not made, endorsed or supported by EPOMAKER or AULA. The product names are used
> only to say which keyboard it works with. It changes settings stored on your keyboard; use it at your own risk
> (see [LICENSE](LICENSE)). It never sends firmware, bootloader or reset commands (see [Safety](#safety)).

## Launch

You need Node.js 24 or newer and Chrome or Edge, with the keyboard plugged in by **USB cable**. The installer and
the scripts are for Windows; the web app itself runs wherever Chrome or Edge has WebHID.

From the folder you cloned or downloaded:

```powershell
cd app
```

```powershell
npm install
```

```powershell
npm run dev
```

Open **http://localhost:5175** in Chrome or Edge, click **Connect**, and pick **AULA EA75MAX** in the browser's list.
Chrome remembers the choice, so later visits connect by themselves. **Demo mode** (next to Connect) runs every page
against a simulated keyboard and sends nothing.

For a fixed build instead of the dev server: `npm run build`, then `npm run preview` (same address).

### As an app on this PC

From the ea75-studio folder:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\install.ps1
```

It builds the app and copies it, with the bridge, to `%LOCALAPPDATA%\Programs\EA75 Studio`. It also adds two things:

- **A task, "EA75 Studio bridge".** It runs the bridge with no window on http://127.0.0.1:5176, for you only,
  without admin rights. Nothing starts at logon: the bridge starts when you open the app. Add `-AutoStart` to the
  install command to also start it at every logon. Once started, it keeps running (about 20 MB, idle) until you
  sign out.
- **A Start menu entry, "EA75 Studio".** It starts the bridge if it isn't running, then opens the app in its own
  Chrome (or Edge) window.

The keyboard keeps everything you send it, so none of this needs to run for your settings to work.

Run the same command again after a change to update the installed copy. To remove all of it:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\uninstall.ps1
```

The first time, click **Connect** and pick the keyboard. Chrome asks again here because 127.0.0.1:5176 is a different
address from the dev server. [design/APP-SHAPE.md](design/APP-SHAPE.md) explains why this was chosen over Electron
or Tauri.

The browser checks in `design/tools/` use Playwright and axe-core, which are not in the app's packages. Install them
once with `npm install --prefix . --no-save playwright-core axe-core` in the repository folder, or point `PLAYWRIGHT_CORE` and
`AXE_CORE` at copies you already have. They drive your installed Chrome; set `CHROME` to use another Chromium build.

Some of these scripts start their own bridge on port 5176. Stop the installed one first, and start it again
afterwards:

```powershell
Stop-ScheduledTask 'EA75 Studio bridge'
```

```powershell
Start-ScheduledTask 'EA75 Studio bridge'
```

**Close the maker's app first.** It polls the keyboard's colors several times a second, and the keyboard has a single
reply buffer, so with both open each app can get the other's replies. This app then stops the command rather than
send half of it, but nothing works reliably until the maker's app is closed.

## What is where

| Page | What it does |
|---|---|
| Effects | The 19 built-in effects + Off: color, rainbow, brightness, speed, direction, saved presets. Changes are previewed on screen and sent live |
| Per-key colors | To-scale keyboard: brush, eraser, eyedropper, marquee select, zones, gradients across a selection; read the colors back from the keyboard; live preview on the keyboard before saving |
| Real-time | Layered effects computed here and streamed to the keyboard (starlight, breathing, rainbow wave, …) on chosen keys; **Follow OpenRGB**: the keyboard takes its colours from one of your OpenRGB devices, so it joins OpenRGB's lighting (needs the [bridge](bridge/README.md)) |
| Music | Turns shared system audio or the microphone into rhythm or amplitude lighting |
| Screen | 135 × 240 display: import GIF/PNG/JPG, frame editor (brush, eraser, text, grid, undo), per-frame delays, RGB565 preview, export GIF, upload; clock sync. Short animations can play several times per loop, so the screen's black moment at each restart comes less often. "Uploaded animations" keeps every upload in this browser so any of them can go back on the keyboard; "Add GIFs" adds many files at once (longer than 141 frames: evenly thinned so they still play in full) |
| Key mapping | Main and Fn layers: keys, shortcuts, Windows actions, media, mouse, macros, multi-key, disable |
| Macros | Record keys and mouse buttons with real, fixed or no delays; step editor; text to macro; memory meter |
| Settings | Key response time, Fn Momentary / Toggle, Win / Alt+Tab / Alt+F4 locks, sleep time, clock; **OpenRGB**: show the keyboard's colours on your other RGB devices and give them back (needs the [bridge](bridge/README.md)) |
| Profiles | Save, load, load-and-send, rename, export and import whole setups |

Everywhere: undo / redo (Ctrl+Z, Ctrl+Y), JSON import / export of everything (top bar), an HSV color wheel with hex
and RGB fields, the screen eyedropper, recent colors and named palettes, a "Sent / Not sent" marker per section, and
an activity log of every command.

## Safety

Firmware update, bootloader / DFU, factory reset and "reset keyboard" are **refused in code** (`app/src/protocol/guard.ts`):
the app only sends opcodes on an allowlist, checks each packet's shape against its header, and has no way to build
those commands. Settings shows them as "Not available in this app". Unit tests check every refusal.

The OpenRGB bridge has its own allowlist. It refuses SaveMode, profile, plugin, settings and zone-resize packets, it
always leaves the EA75 out, and it never saves anything to a device. See [bridge/README.md](bridge/README.md).

## Tools for testing

| Command (in `app/`) | What it does |
|---|---|
| `npm test` | Unit tests: our packets against the maker's app's own captured packets (byte for byte) and against what the keyboard returned, the guard, effects, screen encoding |
| `node cli/ea75.ts list` | Shows the keyboard's HID interfaces (sends nothing) |
| `node cli/ea75.ts read` | Reads the live key colors (read only) |
| `node cli/ea75.ts light <mode> <hex> <rainbow 0/1> <bright> <speed> [dir]` | Sets an effect |
| `node cli/ea75.ts dry <command…>` | Prints the packets a command would send, sends nothing |
| `node cli/hwtest.ts <modes|bright|dir|stream|streamcheck|config|screen>` | The real-keyboard checks used for the report below; always restores your effect at the end. `config` re-sends the options, main layer and macro your keyboard already has; `screen` uploads a test picture (four color bands) |
| `node cli/capture-extract.ts` | Rebuilds `test/fixtures/captured.json` from a hook log of the maker's app (`analysis/captures/`; the raw logs are not in the repository, the extracted cases are) |
| `node cli/screen-test-image.ts` / `node cli/screen-capture.ts` | Write the test GIF for the maker's app / rebuild its captured screen upload, render the frames and compare with ours |

## Parity with the maker's app

Feature list from [analysis/FEATURES.md](analysis/FEATURES.md). **App** = works in this app (checked in Demo mode
in the browser). **Keyboard** = sent to a real EA75 Max and confirmed by its acks, the commit checksum and a read-back of
the LED colors. **Pass (acked)** = acks and checksum only, because the keyboard has no way to read that setting back;
for these, our packets are also byte-identical to the ones the maker's app sent for the same setting (captured with
a passive hook while it ran). "Not sent" means the app builds the packets but they have never gone to a real keyboard.

| Maker's app feature | App | Keyboard | Notes |
|---|---|---|---|
| Find the keyboard over USB, show connection state | Pass | Pass | WebHID, command interface `FF13`; reconnects by itself |
| 2.4G receiver: show it, say "Settings need the USB cable" | Pass | Not tested | No receiver was plugged in |
| Battery gauge | Not done | — | Read over the 2.4G receiver only |
| Effects: 19 built-in + Off | Pass | **Pass** | All 20 acked, checksums match, read-back fits each effect |
| Effect color + rainbow toggle | Pass | **Pass** | Byte order R G B confirmed by read-back; 255 reads back as 253 |
| Brightness 0–5 | Pass | **Pass** | Read-back `00`, `2F`, `5F`, `8E`, `BE`, `FD` |
| Speed 0–5 | Pass | **Pass** | Speed 0 and 5 move Scrolling at clearly different rates |
| Direction (4-way / 2-way) | Pass | **Pass** | The maker's values (captured): Rolling → 0, ← 1; Scrolling ↑ 2, ↓ 3. Acked; in the read-back → and ← run opposite ways |
| User lighting: per-key colors, saved on the keyboard | Pass | **Pass** | `04 13` mode `0x80` + `04 23` table; checksum and read-back match |
| Read the colors back from the keyboard | Pass (new) | **Pass** | `04 F5`; the maker's app has no button for this |
| Real-time lighting (streamed effects) | Pass | **Pass** | `04 20` frames read back exactly; about 14 frames a second at most (70 ms each) |
| Music rhythm / amplitude | Pass | Pass (stream) | Same `04 20` stream; audio from shared system audio or the microphone |
| Screen: import GIF/PNG/JPG, frame editor, delays, export GIF | Pass | — | All in the browser |
| Screen: "Uploaded animations" list (save, rename, put back, open in editor, delete) | Pass | [unverified] | Stored in this browser (IndexedDB); checked in Demo mode by `design/tools/check-screen-library.mjs` |
| Screen: upload to the keyboard | Pass | **Pass** | `04 72` + 4 KiB pages, byte-for-byte the maker's upload of the same frames (captured); every page answered; the test picture showed on the screen the right way up. Replaces the animation on the screen |
| Clock sync | Pass | **Pass** (acked) | Same bytes the maker's app sends at every start; the time on the screen wasn't looked at |
| Key mapping: main layer | Pass | **Pass** (acked) | `04 11`; key, key + modifiers, disabled and default match the maker's packets. Mouse, media, macro and multi-key entries [unverified] |
| Key mapping: Fn layer | Pass | Not sent | `04 27`; same table layout as the main layer, not seen in the capture |
| Macros: record, edit, delays | Pass | **Pass** (acked) | `04 19` + `04 15`; key steps match the maker's packets. Mouse steps and play modes [unverified] |
| Settings: Win / Alt+Tab / Alt+F4 locks, Fn Momentary / Toggle | Pass | **Pass** (acked) | `04 17`; each switch matches the maker's packet |
| Settings: sleep, key response | Pass | **Pass** (acked) | No Sleep, 1 min, levels 1 and 2 captured; 5 / 30 min and levels 3–5 follow the menu order [unverified] |
| Profiles: save, load, rename, import / export | Pass | — | Kept in the app, as in the maker's app |
| Profiles: load and send | Pass | Mostly | Lighting, settings, main layer, macros and screen are verified; the Fn layer part is not |
| Firmware update, factory reset, reset keyboard | Refused | Never sent | Project rule; refused in code and covered by unit tests |

Added beyond the maker's app: to-scale keyboard with brush, eraser, marquee and zone select, gradients across a
selection, live preview on the keyboard before saving, HSV wheel with hex / RGB fields, screen eyedropper, recent colors
and palettes, effect presets, undo / redo everywhere, JSON import / export of everything, the per-key read-back, and a
log of every command sent.

## Not verified

Everything here is marked [unverified] in [analysis/PROTOCOL.md](analysis/PROTOCOL.md) §9, with the reason.

- **The `04 72` argument.** We send `01` where the maker's app sends its list position; the keyboard accepts it and the
  picture shows correctly, but what the byte means is unknown.
- **What wasn't in the capture.** The Fn layer (`04 27`); mouse, media, macro and multi-key key entries; mouse steps
  and play modes in macros; sleep 5 / 30 min and response levels 3–5 (not clicked: those menus open over the maker's
  Reset buttons). These use the sister project's bytes or the menu order.
- **What the settings do when you type.** Options, the main layer and macros are acked and match the maker's packets,
  but nobody has pressed keys to see, for example, that the Win lock blocks the Win key, or what Fn Toggle changes.
- **Frame rate in Chrome.** About 14 frames a second was measured from Node; Chrome on the real keyboard wasn't timed.
- **The colors you see.** The keyboard reads back exactly what was sent, in R G B order. Nobody has yet looked at the
  LEDs to confirm, for example, that `#FF8000` looks orange.
- **2.4G receiver.** Whether settings work through it, and how to read the battery level.
- **Clock on the screen.** The packet is byte-for-byte what the maker's app sends; whether the screen shows the right
  time needs a look at it.
- **The black moment when an animation starts over.**
  - Seen on a real keyboard with a 6-frame, 0.6 s GIF.
  - The decoded frames have no black frame, and our upload matches the maker's byte for byte (all but the unexplained
    `04 72` argument), so it looks like the keyboard's own player [unverified].
  - Not checked: whether the maker's app shows the same. "Times per loop" on the Screen page makes the moment rarer.

## Not done, and why

- **Open a program, open a website, type text from a key.** On this keyboard those are done by the maker's app running
  in the background: the key sends a code and the app acts on it. A web page can't run in the background like that.
  The Key mapping page says so and suggests a macro for typed text.
- **Firmware update, bootloader, factory reset, reset keyboard.** Blocked by a project rule and refused in code. Use the
  maker's tools for those, or the keyboard's own key combination.
- **Settings over the 2.4G receiver.** The dongle uses a different transport that hasn't been checked on this keyboard.
  The app says "Settings need the USB cable" when it only sees the receiver. Battery level (read over the dongle) is not
  shown for the same reason.
- **System audio without screen sharing.** Browsers can't open Windows' loopback device directly. Music uses "Share
  system audio" in Chrome's share dialog (the video track is dropped at once) or the microphone.
- **Per-application profile switching.** The maker's database has an `app` column but no UI for it; the web app can't
  see which program is in front anyway.
- **XML import/export in the maker's format.** Profiles and the whole setup export as JSON instead.

## Licence

MIT, see [LICENSE](LICENSE). The libraries the app uses (React, Motion, three.js, gifenc) are MIT too.
