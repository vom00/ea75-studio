# Phase 5

(a) and (b) B1 are built. You approved `three`, and then (b) ("Start"). B1 is tested against a fake OpenRGB. Against
the real OpenRGB on this PC it has only read so far (see "(b) Status"). Facts I checked are stated plainly.
Everything else is marked [unverified].

## (a) Status: built

- **Package:** only `three` 0.187.0 (MIT). `@types/three` was installed and then removed: it pulls in 8.7 MB
  more (`@dimforge/rapier3d-compat` 7.3 MB, `@tweenjs/tween.js`, `fflate`, `meshoptimizer`, two type packages),
  and TweenJS is on your never-use list. Instead, `src/components/three.d.ts` declares by hand just the parts
  of three the preview calls.
- **Files:**
  - New: `Keyboard3D.tsx` (lazy chunk), `KeyboardStage.tsx` (flat or 3D on the stage), `view3d.ts` (the
    remembered switch and the WebGL check), `keyboardArt.ts` (sizes and key colours, shared with the flat
    drawing), `three.d.ts`.
  - Changed: Effects and Per-key now use the stage, with "Show in 3D" / "Show flat".
  - Nothing in `src/protocol`, `cli` or `analysis` changed.
- **Changes from the plan:**
  - Tilt range is 15–60° (not 10–40°), starting at 38°.
  - The camera distance is fitted to each angle, so the case always fills the width.
  - Under reduced motion you can still drag to tilt, since you move it directly. "Reset view" jumps instead
    of easing, and the 3D view only fades.
  - The main chunk grew 1.7 KB gzip (the plan said ±1 KB), for the stage wrapper and the switch.
- **Results** (`design/tools/check-3d.mjs`, Chrome on the RTX 3060 Ti through ANGLE/D3D11):
  - three is only in the 3D chunk: 571 KB, 145 KB gzip.
  - Layout shift 0 switching on and off.
  - The Flowing effect plays with frame gaps p50 4.2 ms and p95 4.5 ms.
  - A click on a 3D key counts as a tap.
  - Arrows tilt, and Home turns back.
  - axe 0 on Effects and Per-key with 3D on, and 0 on all nine pages with it off.
  - 20 on/off switches leave no canvas or context behind.
  - Switching sends nothing: no Activity log lines.
  - Under reduced motion there is no transform on the 3D layer or the log drawer.

## (b) Status: B1 built, tested against a fake OpenRGB

- **What it is.**
  - `bridge/` is a small local server that uses only Node built-ins and has no dependency. See
    [bridge/README.md](../bridge/README.md).
  - In Settings, an "OpenRGB" panel lists your OpenRGB devices.
  - "Show keyboard colours" spreads the keyboard's per-key colours, or its effect, left to right over the devices
    you tick.
  - "Give back" restores each device's own mode and colours, then reads them back to check. Stopping the bridge
    does the same.
  - The EA75 is always left out, and Demo mode sends nothing.
- **Checked against OpenRGB's own documentation** (`OpenRGBSDK.md` and `RGBControllerInterface.h` on master):
  - Header: the 16-byte `ORGB` header.
  - Strings and sizes: string length prefixes include the NUL, and `data_size` counts itself.
  - Colours are sent as R, G, B, 0.
  - Protocol versions 0–5: the bridge uses min(server, 5).
- **Changes from the plan:**
  - **No token.** Instead, the bridge answers only requests addressed to `127.0.0.1` or `localhost`. That blocks
    DNS rebinding.
  - **Only this app may call it.** Requests from other pages' origins are refused, so other websites can't use it.
    The bridge accepts only JSON POSTs.
  - **Why the token went.** A token would only have kept out programs already running on this PC, and those can
    reach OpenRGB's port 6742 directly anyway. So it added a paste step and no protection.
  - **It is not a packet relay.** The browser sends a small JSON request, and the bridge builds the packets itself.
    It can build only these: protocol version, client name, controller count, controller data, set custom mode
    and update LEDs. UpdateMode is used only to put back a mode it recorded itself. Everything else throws
    `Refused`.
  - **The blocked list lives in `bridge/codec.ts` and `bridge/README.md`.** It includes SaveMode, profiles,
    plugins, settings, zone resize and rescan. It is not in PROTOCOL.md, because the design-pass rules keep
    `analysis/` unchanged.
  - **No status pill, and no server-sent events.**
    - State shows only in the Settings panel.
    - The panel fetches when you act.
    - Nothing is fetched until you click "Look for the bridge", or until the bridge has been found in this
      browser before.
  - **New: repaint detection.** The bridge reads each device twice, 250 ms apart. If something else keeps changing
    a device's colours, the panel says so.
- **Results:**
  - **Bridge** (`npm test` in `bridge/`): 17/17 tests, against a fake SDK server that records every packet. The
    tests check:
    - that every blocked id is refused;
    - that only the allowed packets went out;
    - give back, for a direct mode and for a hardware effect;
    - Ctrl+C give back;
    - that the EA75 is left out;
    - Host and Origin refusals.

    Typecheck clean.
  - **Panel** (`design/tools/check-openrgb.mjs`):
    - It goes through no bridge, bridge found, list, show and give back.
    - Modes read back as they started.
    - The first-send question appears once.
    - Demo mode disables Show.
    - axe 0, no console errors.
  - **App** (`npm test` in `app/`): 88/88. Typecheck clean. Main chunk 177.24 KB gzip, as before.
- **The real OpenRGB, read only** (2026-11-26, `design/tools/check-openrgb-live.mjs`):
  - **Starting the server.** You left the choice to me, so I picked the one that lasts only until OpenRGB restarts.
    - I showed the running OpenRGB through its own tray handler.
    - I pressed Start Server in its SDK Server tab, which was already set to `127.0.0.1:6742`.
    - I put the window back in the tray with the tray menu's Show/Hide.
    - OpenRGB was not restarted, its settings file is unchanged, and the logon task is unchanged.
  - **Connecting.** OpenRGB answers protocol 6, and the bridge uses 5.
  - **Devices.** All three parsed strictly:
    - Razer Viper Ultimate (Wireless), 1 LED;
    - Razer Mouse Dock Chroma, 1 LED;
    - ASRock B850M-C, 241 LEDs in 4 zones.

    The EA75 is not listed in OpenRGB.
  - **Repainting.** All three are flagged: the Effects plugin's Spectrum Cycling keeps changing them. The panel shows
    the warning on each.
  - **The panel.** Axe 0 and no console errors. Show stays off until a device is ticked.
  - **What was sent.** Only packets 40, 50, 0 and 1. Nothing was shown or given back, so no device changed.
  - **Afterwards.** The effect was still running: colours kept moving on all three.
- **Not done.** No colours were shown on the real devices. The Effects plugin would paint over them within about
  33 ms. A real show and give back would need that effect paused first, which changes your synced setup.
- **Web app or PC app:** see [APP-SHAPE.md](APP-SHAPE.md). Recommended: install it as an app window served by the
  bridge. That works offline and needs no new dependency.

## (c) Status: B2 built, the EA75 joins OpenRGB's lighting

Your Phase 5 brief asked for a bridge "so the EA75 can join the OpenRGB lighting already set up on this PC". B1 sends
the other way. This is the direction the brief asked for.

- **What it is.**
  - The Real-time page has a "Follow OpenRGB" panel. Choose an OpenRGB device, and the keyboard shows its colours in
    place of the layers.
  - Turn on "Run on keyboard" and they stream to the EA75 on the existing real-time path (`useStream`, 04 20 frames,
    the same guard). Nothing new goes to the keyboard.
  - When Spectrum Cycling moves the mouse, dock and board, the keyboard moves with them.
- **Choices on the panel:**
  - **Device.** Any device OpenRGB lists, except the EA75, which is never offered.
  - **LEDs.** For a device with zones, all LEDs or one zone. The ASRock lists the 12 V header and three addressable
    headers.
  - **On the keys.** "Across the keys" runs the device's LEDs left to right over the keyboard. "One colour" uses
    their average.
  - Brightness and frames per second come from the page's Output panel.
- **Bridge.** One new route, `GET /api/openrgb/colors?key=`. It reads that device with packet 1 and nothing else.
  It refuses the EA75 and unknown keys, and logs once when the device being followed changes.
- **Files.**
  - New: `src/lib/openrgbFollow.ts` and `src/components/FollowPanel.tsx`.
  - Changed: `src/pages/LivePage.tsx`, one hint line in `OpenRGBPanel.tsx`, `bridge/server.ts`.
  - Nothing in `src/protocol`, `cli` or `analysis` changed.
- **Results:**
  - **Bridge:** 18/18 tests. The new test checks reads only, a change seen on the next read, and that the EA75 and
    unknown keys are refused.
  - **App:** 93/93 tests, with 5 new ones for the mapping. Typecheck clean. Build: main chunk 179.07 KB gzip
    (+1.8 KB).
  - **`check-follow.mjs`** (fake OpenRGB, Demo mode):
    - every panel state;
    - the preview moves with a device an effect keeps repainting;
    - "Across" differs left to right, and "One colour" is even;
    - Run on keyboard works, and the layers show as paused;
    - turning the follow off goes back to the layers;
    - axe 0, no errors, and the bridge only read.
  - **`check-follow-live.mjs`** (your real OpenRGB, Demo mode, read only):
    - The on-screen keyboard follows the Viper Ultimate's Spectrum Cycling, at 13 reads a second once settled.
    - The ASRock's five LED choices are listed.
    - Only reads were made. Each bridge read takes about 1–3 ms.
  - **All pages:** axe has no serious or critical issues at 1024 and 1440, and there are no console errors.
    Reduced-motion check clean.
- **Not verified:**
  - The real EA75 following OpenRGB has not been watched [unverified]. It uses the real-time path verified in Phase 4
    of the build (`04 20` frames read back exactly), so it should match the preview.
  - It runs only while the Real-time page is open, like every streamed effect here.
  - It needs the bridge and OpenRGB's SDK server running.

## (d) Status: installed on this PC

- **How:** `deploy\install.ps1`, as described in [APP-SHAPE.md](APP-SHAPE.md):
  - a copy in `%LOCALAPPDATA%\Programs\EA75 Studio`;
  - a logon task that runs the bridge with no window on 127.0.0.1:5176;
  - a Start menu entry, "EA75 Studio".
  `deploy\uninstall.ps1` removes all three.
- **Checked:** `check-installed.mjs` passed:
  - the page is served by the bridge and works offline, with no installability errors;
  - Settings and Real-time reach your real OpenRGB, and only reads were made;
  - there were no console errors.
- **OpenRGB's SDK server at logon.** With your OK, OpenRGB's own logon task, "RGB Sync - OpenRGB synced effect", now
  also passes `--server --server-host 127.0.0.1`.
  - The restart-after-sleep task reruns it, so the server is also back after sleep.
  - It is logged as row 25 of `rgb-sync\changes.md`, with the old task saved in `rgb-sync\logs\baseline\`.
  - **Tested with `restart-openrgb.ps1`:**
    - the server listened on 127.0.0.1:6742 only;
    - no window opened;
    - all three devices kept cycling (read twice through the installed bridge, reads only).
- **Not verified:** both logon tasks starting by themselves at the next logon [unverified].

## (a) A 3D keyboard preview, loaded only when asked for

**What you get.** A "3D" switch on the Effects and Per-key pages. When it is on, the stage shows the keyboard
as a 3D model you can tilt. It uses the same colours, effects and underglow as the flat keyboard. It is a
preview only: painting, selecting and every keyboard shortcut stay on the flat keyboard, which stays the
control that screen readers and the keyboard use.

**Package to approve**

| Package | Purpose | Licence | Install size | Ships in the app |
|---|---|---|---|---|
| `three` 0.187.0 | WebGL renderer, geometry, materials | MIT | 21.0 MB unpacked (`npm view`) | Only the parts used, in a separate chunk loaded when 3D is switched on. About 130–180 KB gzip [unverified]; measured after the build. |
| `@types/three` 0.187.0 (dev) | TypeScript types | MIT | 1.9 MB unpacked (`npm view`) | Nothing |

Not proposed: react-three-fiber, drei, postprocessing (more weight than a single model needs), Babylon (on your
never-use list).

**How it is built**
1. `src/components/Keyboard3D.tsx`, loaded with `React.lazy(() => import(...))`. The main bundle must not
   contain three. The build output is checked for it.
2. The model is built from `KEYS` / `BOARD_W` / `BOARD_H` in `src/protocol/layout.ts`, which it only reads.
   That is our own layout data, so there are no Epomaker meshes, textures or images. The caps are one
   `InstancedMesh` (80 instances, one draw call): a rounded box with the face inset, coloured per instance from
   the same `look()` maths the flat keyboard uses. The case and plate are two extruded rounded rectangles.
3. The underglow is the 128-px glow canvas the flat keyboard already paints each frame. It becomes a
   `CanvasTexture` on a plane under the case, with additive blending. The glow is computed once for both views.
4. It renders on demand, only when colours change or the view moves. The animation clock is the one the
   Effects preview already uses, and the existing Pause control stops it. It stops completely when the tab is
   hidden or the stage scrolls out of view. DPR is capped at 2.
5. Moving the view: drag to tilt, within ±25° yaw and 10–40° pitch. There is no free orbit and no zoom.
   Arrow keys tilt it when it has focus, and a "Reset view" button sits beside it. The motion rules apply:
   the house ease, nothing over 300 ms, no auto-rotate.
6. Reduced motion: the camera is fixed and the 3D view only crossfades in and out. No WebGL (or a lost
   context): the switch is disabled, with the reason on it, and the flat keyboard stays.
7. No layout shift: the 3D canvas takes the flat keyboard's box (same `aspect-ratio`), with the flat keyboard
   showing until the chunk has loaded.

**Checks before it counts as done.** A `check-3d.mjs` with the same tools as now: main-chunk size unchanged
(±1 KB), 3D chunk size reported, frame time p95 under 16.7 ms while the Effects preview runs at 1440 × 900,
CLS 0 when switching, axe 0 on both pages, reduced-motion run, and nothing sent to the device by turning 3D on
or off (Demo mode).

## (b) OpenRGB bridge

**Facts that shape it**
- A web page cannot open a raw TCP socket. Chrome's Direct Sockets API is limited to Isolated Web Apps
  [unverified]. So the app cannot reach OpenRGB's SDK server by itself; it needs a small local relay.
- OpenRGB's SDK server listens on TCP 6742 by default and speaks a binary protocol: a 16-byte header
  (`ORGB` magic, device index, packet id, data size), then the payload [unverified, to be checked against
  OpenRGB's own SDK documentation before any code].
- I have not checked whether OpenRGB on this PC already lists or drives the EA75 (0C45:800A). It would also
  matter if OpenRGB and this app both held the keyboard's HID interface. Both are [unverified], and checking
  means touching your OpenRGB setup, so I will ask first.

**Two directions, one recommended**
- **B1, recommended first: EA75 Studio as an OpenRGB client.** It lists your other OpenRGB devices and pushes
  the keyboard's current theme or effect colours to the ones you tick, for example "match my mouse and strip
  to the keys". It reads first and pushes only when you press a button. The keyboard itself still goes
  through this app's protocol layer, unchanged.
- **B2, later and only if B1 is useful: the EA75 as a device inside OpenRGB.** OpenRGB's colours reach the
  keyboard through this app's existing real-time path (`useStream`, 04 20 frames, the same guard). The app
  must be open for it to work. If OpenRGB already supports this keyboard, B2 is pointless and would fight
  over the device.

**The relay (both directions)**
- A new `bridge/` folder at the repo root, so `cli/`, `analysis/` and `src/protocol/` are not touched. It
  uses only Node built-ins (`node:net`, `node:http`): no new dependency. The browser talks to it with
  `fetch` (POST) and `EventSource` (server-sent events). No WebSocket library is needed.
- It listens on 127.0.0.1 only. It needs a random token printed at start and pasted into Settings once, and
  it checks the request's Origin against the app's own origin.
- It has an allowlist of OpenRGB packets it will forward: protocol version, client name, controller count and
  data, set custom mode, update LEDs / zone LEDs / single LED. Everything else is refused in code. That
  includes **SaveMode** (writes a mode into a device's own memory), profile save, load and delete, and any
  packet it cannot name. These go in PROTOCOL.md under BLOCKED, as the keyboard's firmware commands are.
- Off by default. A "Connect to OpenRGB" switch in Settings shows the address, and the status pill shows the
  link state.

**Steps where I stop and ask**
1. Before the first connection to OpenRGB on this PC, even a read-only controller list.
2. Before the first colour push to any OpenRGB device. This is the same one-time ask as the keyboard's
   first send.
3. Before B2 starts, after you have seen what B1 found.

**Tests.** The packet codec is unit-tested against a fake SDK server (`node:net` in vitest) built from the
documented format. The allowlist is tested by sending every refused packet id. Nothing in the tests touches
the real OpenRGB.

## Order and size
1. (a) is done (see Status above).
2. (b) B1 is built. It is tested against the fake server and has read from the real OpenRGB. Still to do: a real
   show, which first needs the Effects plugin paused.
3. B2 (the keyboard follows OpenRGB) is built; see (c). It suits your Effects plugin setup better than B1.
4. Installed as an app on this PC; see (d).
