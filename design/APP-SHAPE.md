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

Run `powershell -ExecutionPolicy Bypass -File deploy\install.ps1` from the ea75-studio folder. It:

1. builds the app (`npm run build`; `-NoBuild` skips this);
2. copies `app/dist` without source maps, plus the bridge's four files, to `%LOCALAPPDATA%\Programs\EA75 Studio`
   (about 1.2 MB);
3. registers a logon task, "EA75 Studio bridge", that runs
   `conhost.exe --headless node server.ts --port 5176 --app <installed app>`:
   - there is no console window;
   - it runs for this user only, without admin rights;
   - it has no time limit, and only one copy runs at a time;
4. adds "EA75 Studio" to the Start menu: Chrome with `--app=http://127.0.0.1:5176/` and the app's icon;
5. waits until the bridge serves the installed page.

Rerun it to update. Before replacing the copy, it asks the running bridge to give back any OpenRGB device it changed.

`deploy\uninstall.ps1` removes the task, the shortcut and the folder. Chrome keeps its own data for the address until
you clear it there: the offline copy and the keyboard permission.

The Start menu entry already opens a Chrome app window, so the "install" click in the address bar is no longer
needed. It still works and gives the same window.

## Checked after installing (`design/tools/check-installed.mjs`, fresh Chrome profile)

- The page came from the installed bridge (`data-served-by="ea75-bridge"`).
- The offline worker is active and controls the page. Chrome reports no installability errors.
- Settings connected to your real OpenRGB and listed the Viper Ultimate, the Mouse Dock and the ASRock.
- Real-time offered "Follow an OpenRGB device".
- Only reads were made, then the check disconnected. There were no console errors.
- Task Scheduler shows the task running. The node process's parent is `conhost --headless`, and no window opened.
- **Not checked:**
  - The task starting by itself at the next logon [unverified].
  - Opening the window from the Start menu entry by hand [unverified]. The check opened the same address in Chrome.

## Not done

- **A tray app (Electron).** Only worth it if you want lighting effects to keep running with every window closed.
  Before adding it I would list the packages, their licences and their sizes.
