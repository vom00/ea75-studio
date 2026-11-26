# EA75 Studio bridge

A small local server that does two jobs:

- **OpenRGB.** It lets the Settings page show the keyboard's colours on your other RGB devices through OpenRGB.
  A web page cannot open a TCP socket, so it cannot reach OpenRGB's SDK server by itself.
- **Installed app.** It serves the built app at http://127.0.0.1:5176, so you can install it as an app window
  (see [design/APP-SHAPE.md](../design/APP-SHAPE.md)).

It uses only Node built-ins (`node:net`, `node:http`) and has no dependencies. It never talks to the keyboard: the
keyboard goes through the app's own protocol layer and its guard, unchanged.

## Run it

You need Node.js 24 or newer. TypeScript runs directly.

```powershell
cd ~\ea75-studio\bridge
```

```powershell
npm start
```

Options:

- `--port 5176` sets the bridge's own port.
- `--openrgb-port 6742` sets OpenRGB's SDK server port.
- `--app <folder>` serves another build.
- `--no-app` serves the API only.

OpenRGB must have its SDK server running. Either press Start Server on OpenRGB's SDK Server tab, or start OpenRGB with
`--server --server-host 127.0.0.1`; this PC's OpenRGB logon task does the latter. The bridge connects only when the
app asks it to.

**Ctrl+C** gives back every device it changed, then stops.

## What it sends to OpenRGB

The browser never sends packets. It calls a small JSON API, and the bridge builds the packets itself in
`codec.ts`. `packet()` builds only these ids and throws `Refused` for anything else:

| Id | Packet | Used for |
|---|---|---|
| 40 | REQUEST_PROTOCOL_VERSION | Agreeing a version: min(OpenRGB's, 5) |
| 50 | SET_CLIENT_NAME | "EA75 Studio" in OpenRGB's client list |
| 0 | REQUEST_CONTROLLER_COUNT | Listing devices |
| 1 | REQUEST_CONTROLLER_DATA | Reading each device's name, modes, zones and colours, and the colours of the device the keyboard follows |
| 1100 | RGBCONTROLLER_SETCUSTOMMODE | Switching a ticked device to its direct mode, only on "Show keyboard colours" |
| 1050 | RGBCONTROLLER_UPDATELEDS | The colours to show, and the colours to put back |
| 1101 | RGBCONTROLLER_UPDATEMODE | Putting a device's own mode back. Built only from a snapshot the bridge recorded itself (`restoreModePacket`), never from a request |

## BLOCKED (refused in code, covered by tests)

| Ids | Packet | Why |
|---|---|---|
| 1102 | RGBCONTROLLER_SAVEMODE | Writes a mode into the device's own memory |
| 1000–1005 | RESIZEZONE … SETHIDDEN | Changes a device's zones, segments or configuration |
| 1130, 1131 | SETDEVICESPECIFIC(ZONE)CONFIGURATION | Changes a device's configuration |
| 140 | REQUEST_RESCAN_DEVICES | Makes OpenRGB run device detection again |
| 150–161 | PROFILEMANAGER_* | Saves, loads, deletes or changes OpenRGB profiles |
| 200, 201 | PLUGINMANAGER_* | Talks to OpenRGB plugins |
| 250–254 | SETTINGSMANAGER_* | Reads or writes OpenRGB's settings |
| 300–304 | LOGMANAGER_* | Changes OpenRGB's log |
| 1051, 1052 | UPDATEZONELEDS / UPDATESINGLELED | Not needed: the bridge sets whole devices |
| 1103, 1150, 52, 120–124 | Protocol 6 packets | Not needed (unreleased protocol) |

Any id not in either table is refused too.

## Safety rules

- **Where it listens.** Only on 127.0.0.1. Requests addressed to any other host name are refused (421), which
  stops DNS rebinding.
- **Who may call it.** The app's own origins only: localhost:5175 or 127.0.0.1:5175 (dev server), and the bridge's
  own address. Other origins get a 403. POSTs must be JSON (415 otherwise). There is no token, because programs
  already on this PC can reach OpenRGB's port directly anyway.
- **The EA75 (USB 0C45:800A) is always left out,** even if OpenRGB lists it.
- **Nothing is saved to a device.**
  - Before the first change, the bridge records each device's mode and colours.
  - "Give back" restores them and reads them back to check. Ctrl+C or a stop does the same.
- **Repainting.** If another program keeps repainting a device (OpenRGB's Effects plugin, for example), the bridge
  reads that from two reads 250 ms apart and the panel says so.
- **Following.** When the keyboard follows a device, the bridge only reads it. OpenRGB and the device stay as they are.
- **One-time question.** The app asks once, in the browser, before the first colours go out.
- **Demo mode** sends nothing.

## API

| Route | Does |
|---|---|
| `GET /api/status` | Bridge and OpenRGB link state, changed devices, last events |
| `POST /api/openrgb/connect` | Connects (read only) and lists devices |
| `POST /api/openrgb/disconnect` | Closes the OpenRGB connection |
| `GET /api/openrgb/devices[?refresh=1]` | The device list. `refresh=1` reads it again |
| `POST /api/openrgb/show` | `{items: [{key, colors: [[r,g,b], …]}]}`: records each device, then shows the colours |
| `GET /api/openrgb/colors?key=` | One device's colours now, for the keyboard to follow (Real-time page). A read only; refuses the EA75 |
| `POST /api/openrgb/give-back` | `{keys?}`: puts back the devices it changed (all if no keys) and checks the read-back |

## Test without OpenRGB

```powershell
npm run fake
```

Starts a fake SDK server on 6799. It has a desk strip, a mouse, case fans, an EA75 stand-in, and a dock that an
"effect" repaints 30 times a second.

```powershell
node server.ts --openrgb-port 6799
```

`npm test` runs the codec and bridge tests against the fake server. The tests check every packet the bridge sent.
`npm run typecheck` uses the app's TypeScript.

## Tried against the real OpenRGB

On 2026-11-26 it ran read only against OpenRGB on this PC:
- The server answered protocol 6, and the bridge used 5.
- It read three devices.
- It flagged all three as repainted by the Effects plugin.
- It sent only packets 40, 50, 0 and 1.

`node design/tools/check-openrgb-live.mjs` repeats that look through the Settings panel without sending anything.
