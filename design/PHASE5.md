# Phase 5

(a) is built. You approved `three` and `@types/three`. (b) is still a plan: it touches the OpenRGB setup on this
PC and needs a new `bridge/` folder outside the UI files, so it waits for your go-ahead. Facts I checked are
stated plainly. Everything else is marked [unverified].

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
2. (b) B1 after you approve touching OpenRGB: the relay, codec and tests first, then the Settings switch, then
   the first push with your OK.
3. B2 only if you ask for it after B1.
