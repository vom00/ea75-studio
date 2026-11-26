# Web app or an app on this PC?

**Short answer: keep it a web app, and install it as an app window from the local bridge.** It then opens from the
Start menu or taskbar in its own window, works with nothing running, and needs no new dependency. Only a tray app (one
that keeps lighting effects running with no window open) would need a real desktop build such as Electron. That is a
large dependency, so I would ask first.

Facts I checked are stated plainly. The rest is marked [unverified].

## What I checked (`design/tools/check-appshell.mjs`, Chrome, normal temporary profile)

- The bridge (`node bridge/server.ts`) serves the built app at http://127.0.0.1:5176.
- Chrome's own installability check (`Page.getInstallabilityErrors`) returns **no errors** there. The manifest loads
  with no errors.
- On that page WebHID is present (`navigator.hid`, secure context).
- **Offline:**
  1. I stopped the bridge and reloaded the page.
  2. The app opened from its saved copy.
  3. Demo mode and the 3D view worked.
  4. Settings said the bridge is not running.
- When I restarted the bridge, the page loaded from it again.
- The dev server (localhost:5175) offers no install and registers no service worker, so development never runs from a
  saved copy.

## The options

| | Browser tab (today) | **Installed app window** (recommended) | Electron app | Tauri app |
|---|---|---|---|---|
| How it starts | `npm run dev`, then open Chrome | Start menu or taskbar icon; opens with nothing running | Its own .exe | Its own .exe |
| Added to install | Nothing | About 20 KB of files (manifest, icons, offline worker) | A bundled Chromium, about 100 MB or more [unverified] | A few MB, uses Windows' WebView2 [unverified] |
| Keyboard (WebHID) | Works (Pass in README) | Same Chrome, same code. Present on the page; not yet tried inside an installed window [unverified] | Has WebHID, but the app must answer the device chooser itself, which replaces Chrome's own permission prompt | WebView2 WebHID support [unverified]; otherwise the HID code would move to Rust, a protocol-layer change you ruled out |
| OpenRGB | Needs the bridge | Needs the bridge running (for OpenRGB only) | Could talk to OpenRGB directly | Could talk to OpenRGB directly |
| Keeps effects running with no window | No | No | Yes (tray) | Yes (tray) |
| New dependencies | None | None | electron plus a packager | Tauri plus the Rust toolchain |
| Safety guard (`src/protocol/guard.ts`) | Unchanged | Unchanged | Unchanged, plus a device-chooser handler to write | Unchanged only if WebHID works in WebView2 |

## Why the installed window

1. **Nothing in the keyboard path changes.** Same browser, same WebHID permission prompt, same guard. The only new
   code is outside `src/protocol`: a manifest, icons, an offline worker and three lines in `main.tsx`.
2. **No big runtime to ship or keep patched.** Chrome or Edge updates itself. An Electron build would carry its own
   Chromium, and its security updates would be yours to ship.
3. **It behaves like an app.** It has its own window and icon, opens offline, and stays in Chrome's app list, where you
   can uninstall it.

**What it does not do.** Real-time and Music run only while the window is open. The app already drives them from a
clock in a worker, so a minimized window should keep them going. I have not measured that in an installed window
[unverified].

## How to install it

1. In `app/`, run `npm run build`. Do this once, and again after each update.
2. In `bridge/`, run `npm start` (or run `node bridge/server.ts` from the ea75-studio folder).
3. Open **http://127.0.0.1:5176** in Chrome or Edge.
4. Click the install button at the right of the address bar. The exact menu wording differs between Chrome and Edge
   [unverified].
5. In the new window, click **Connect** and pick the keyboard once. 127.0.0.1:5176 is a different address from
   localhost:5175, so the browser asks again.

After that the window opens by itself. Start the bridge only when you want OpenRGB, or to load a new build.

## Not done, needs your OK

- **Starting the bridge at login** (a Startup shortcut or a scheduled task). It changes a Windows setting, so I left
  it out.
- **A tray app (Electron).** Only worth it if you want lighting effects to keep running with every window closed.
  Before adding it I would list the packages, their licences and their sizes.
