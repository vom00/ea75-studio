# EA75 Max official driver: feature inventory

Target: `EA75MAX Driver` "Beta 1.0.0.0", installed at `C:\Program Files (x86)\EA75MAX\`, analysed from a copy in
`analysis/official-app-copy/` (`DeviceDriver.exe` SHA-256 `e92e83b8…620e3e`, `mui.dll` `5196a33b…256a88`).
Host: Windows 11 Pro 10.0.26300 x64.

## How this was established

| Tag | Evidence | What it proves |
|---|---|---|
| **[X]** | `config.xml`, `layouts/rgb-keyboard.xml` | Which menus this model turns on, limits, IDs |
| **[L]** | `language/1033.lan` (English UI strings, IDs in brackets) | That a control or label exists in the shared UI |
| **[DB]** | Read-only copy of `%LOCALAPPDATA%\EA75MAX Driver Files\db\EA75MAX_datav1.db` | What the app stores and the values you last set |
| **[C]** | Byte-level scan of `DeviceDriver.exe` (`analysis/static/*.txt`) | That a code path sends that command |
| **[P]** | Sibling projects for the same OEM driver (`analysis/prior-art/`) | Meaning of payload fields, not yet seen on your board |

REA 6.7.0 confirmed both binaries are native x86 PE32 (no .NET, no Electron), so the JavaScript/.NET analysers do not
apply. Deeper native decompilation would need Ghidra, which is **not installed** (your rule: ask first).

The `.lan` file is shared by several OEM keyboards (its caption says "M87 keyboard") and contains strings for features
this model hides. A feature is listed as present only when **[X]** enables it, or **[DB]**/**[C]** shows it in use.

## Menus enabled for this model [X]

`<menu macro="1" light_mode="1" sidelight="0" user_light="1" custom_light="1" music="1" screen="1" />`
`<menu_wireless macro="1" light_mode="1" sidelight="0" user_light="1" music="1" screen="0" />`
`<function fn_layer="1" sleep_time="1" key_respondtime="1" />`

| Tab | Wired | 2.4G dongle |
|---|---|---|
| Home / device | yes | yes |
| Lighting Mode | yes | yes |
| User Lighting (per-key static colors) | yes | yes |
| Real-time Lighting (`custom_light`) | yes | **no** (absent from `menu_wireless`) |
| Music Rhythm | yes | yes |
| TFT Screen | yes | **no** (`screen="0"`) |
| Macro Manager | yes | yes |
| Custom Key (remap, top + Fn layer) | yes | yes [unverified on wireless] |
| System Settings | yes | yes [unverified on wireless] |
| Side lights | **no** (`sidelight="0"`) | no |

**Wireless note.** `config.xml` lists a 2.4G mode (dongle VID `05AC` PID `024F`, interface `MI_03`) and the code has a
separate dongle transport with 16 call sites [C]. The app's own message [L 62] says only *Bluetooth* is unsupported.
So the official app appears to configure over 2.4G too. That is **[unverified]** on your keyboard: you said settings need
the cable. The new app will be wired-first and say so when it only sees the dongle.

## 1. Home / connection

- Detects the keyboard by VID/PID and interface [X]: USB `0C45:800A` (`MI_00` used as the presence match), 2.4G `05AC:024F`.
- Shows connected/disconnected picture, connection type icon (USB, 2.4G, Bluetooth) and a battery gauge with charging icon [C: `BatteryCtrl`, `icon_battery*`, `icon_charge`].
- Battery over the dongle uses request `20 01` [C: header store at 0x435875] [P: reply byte 3 = percent].
- Bluetooth GATT UUIDs for Battery Service `0x180F` and HID-over-GATT `0x1812` are present [C strings]. [unverified] whether battery is read over Bluetooth.
- Messages: "Please Connect a Device", "Looking for device…", Bluetooth not supported [L 60–63].

## 2. Lighting Mode (onboard effects)

19 effects plus Off. Names come from [L 521–540]; the **[DB] `t_light_data`** rows tie each name to its mode number:

| Mode | Name | Controls (`config_func`) [DB] |
|---|---|---|
| 1 | Static | 0x31 brightness, color, rainbow |
| 2 | SingleOn | 0x33 brightness, speed, color, rainbow |
| 3 | SingleOff | 0x33 |
| 4 | Glittering | 0x33 |
| 5 | Fluttering | 0x33 |
| 6 | Colourful | 0x03 brightness, speed |
| 7 | Breath | 0x33 |
| 8 | Spectrum | 0x03 |
| 9 | Outward | 0x33 |
| 10 | Scrolling | 0x3B + 4-way direction |
| 11 | Rolling | 0x37 + 2-way direction |
| 12 | Rotating | 0x37 |
| 13 | Explode | 0x33 |
| 14 | Launch | 0x33 |
| 15 | Ripples | 0x33 |
| 16 | Flowing | 0x37 |
| 17 | Pulsating | 0x33 |
| 18 | Tilt | 0x37 |
| 19 | Shuttle | 0x33 |
| 0 | LED Off | none |

- `config_func` bit meanings are from [P]: 0x01 brightness, 0x02 speed, 0x04 two-way direction, 0x08 four-way direction, 0x10 single color, 0x20 rainbow ("Colorful").
- Brightness 0–5, speed 0–5; defaults mode 11, brightness 5, speed 3 [X `<light …>`].
- Direction arrows: left, right, up, down [C: `img_direction_*`].
- Color: 8 preset swatches (`default_color1..8` [DB]), a color wheel (`CirclePalette`) and a "Colorful" (rainbow) toggle [L 79–85].
- **Your current setting [DB]:** mode 3 SingleOff, rainbow on, brightness 5, speed 5 (row with `status=1`).

## 3. User Lighting (per-key static colors, onboard)

- Named per-key color schemes [DB `t_userlight_data`, `t_userlightrgb_data(key_code, key_rgb)`], with brightness and speed.
- Sent as "per-key mode" (`04 13` with mode byte `0x80`) followed by a 144-entry `[index R G B]` table (`04 23`) [C: 0x44b8xx / 0x44b9xx] [P].
- Import/export as XML [C: `light (*.xml)`, `lightinfo`, `keyinfo`, `rgbvalue`].
- You have none saved [DB: 0 rows].

## 4. Real-time Lighting (`custom_light`, software-driven)

- Per-key effects chosen from [L 370–378]: Static On, Starlight, Fluttering, Dynamic Breathing, Colorful Fountain, Rainbow Wave, Following Currents, Peak Revolving, Turn Off Lighting.
- Stored in [DB `t_customlight_data`, `t_customrgb_data(keycode, rgbvalue, light_mode, colortype, light_type)`]; you have one scheme, "Real-time Lighting 1", with no keys set.
- Streamed with `04 20` packets through a second send routine [C: 0x427fd0, 0x432930]. [P] says this is a live stream, so it only runs while the app runs [unverified on EA75].

## 5. Music Rhythm (software-driven)

- Effects [L 101–120]: Rhythm, Amplitude; foreground color schemes Green/Yellow/Red, Rainbow, Reverse Rainbow, Gradient, Spectrum Cycle, White, Red, Orange, Yellow, Green, Cyan, Blue, Purple, Off, Ambilight; background mode and background brightness.
- Audio source: Windows "Default Loopback Device" (what the PC is playing) [C string].
- Stored in [DB `t_musiclayer_data`]: you have "New Music Effect 1" (foremode 4, amplitude 300, background brightness 100).
- Uses the same `04 20` stream as real-time lighting [C] [unverified which call site belongs to which feature].

## 6. TFT screen (wired only)

- Screen 135 × 240, one animation slot, up to **141 frames**, 256-byte header [X `<screen gif_headlength="256" gif_maxframes="141" gif_count="1" width="135" height="240"/>`].
- Per-frame delay, allowed 30–500 ms [L 807]; per-frame and "all frames" delay editing [L 825–826].
- Import GIF / JPG / PNG; frame editor with brush (fine/medium/thick), eraser, text with font size and color, grid, copy/delete frame, undo, clear [L 800–887].
- Save and export GIF; "Upload to keyboard" [L 819–821, 848]. Upload is `04 72` on the command interface plus 4096-byte pages on the screen interface [C: 0x42306d, page writer 0x44f1b0] [P: RGB565 frames, about 145 ms per page].
- Clock sync, labelled "Time Syns" [L 827]: `04 28` [C: 0x423acd].
- Library of saved animations [DB `t_ledlayer_data`, `t_ledframe_data`]: you have 10 (45 to 188 frames each) under `%LOCALAPPDATA%\EA75MAX Driver Files\led\EA75MAX\`.

## 7. Custom Key (remap)

- Two layers: Top and Fn [L 290–291]; `fn_layer="1"` [X]. Fn switch with Momentary and Toggle [L 292–294].
- Per-key action types [L 201–279]:
  - default key, disable key
  - single key or shortcut with Ctrl/Shift/Alt/Win
  - combo of up to 3 keys ("Multi-Key")
  - mouse: left, middle, right, double click, wheel up/down, buttons 4 and 5
  - media: play/pause, stop, previous, next, volume up/down, mute
  - Windows: show desktop, my computer, lock, close window, switch windows, log off, sleep, shutdown, restart
  - launchers: calculator, mail, media player, home page, browser back/forward/refresh/stop/search/favorites
  - assign a macro
  - *open program, open website, send text*: these only work while the official app runs [P], because the keyboard just reports a key and the app does the action.
- Sent as one whole layer per write: `04 11` (top) or `04 27` (Fn), 9 data packets [C: 0x4185dc with count 9] [P].
- Import/export as XML (`Custom Key (*.xml)`). You have no remaps [DB].

## 8. Macro Manager

- Record keyboard and mouse input, with recorded intervals, no intervals, or a default interval; edit delays; insert above/below; move up/down; delete [L 300–342].
- Play modes: once, N times (1–255), until the key is pressed again, while held ("release to stop"), click to play [L 241–247].
- Space limit warnings [L 361–363]. Import/export as XML.
- Sent as `04 19`, then `04 15` with data pages [C: 0x42d63b, 0x42dab3] [P]. You have no macros [DB].

## 9. System Settings

| Setting | Values | Stored on keyboard? |
|---|---|---|
| Key response time (debounce) | Level 1–5 (wired ≈2–3 ms … ≈17–18 ms) [L 600–624] | yes, `04 17` [C] |
| Sleep time | No sleep, 1 min, 5 min, 30 min [L 141–145] | yes, `04 17` [C] |
| Disable Windows key / Alt+F4 / Alt+Tab | on/off [L 160–162] | yes, `04 17` [C] [P] |
| Fn switch | on/off [DB `fn_switch`] | yes, `04 17` [P] |
| Language | zh-TW, zh-CN, English (a Korean file ships but is not listed) [X] | app only |
| Automatic start | `HKCU\…\Run` → `DeviceDriver.exe -hide` [C] | app only |
| Close button behavior | minimize to tray, or exit [L 170–172] | app only |
| Reset Keyboard / Factory Reset | [L 152–153, 165–168] | **BLOCKED**, see PROTOCOL.md |
| Driver update / Firmware update | downloads `Keyboard-Software-Setup.zip` / `FirmwareUpdateTool.zip` into a temp folder and runs them [C]. Update URLs in `config.xml` are empty. | **BLOCKED** |

Current values [DB]: sleep 1 min, key response level 2, Win/Alt+F4/Alt+Tab locks off, Fn switch off.
Config keys `gamemode` and `sleep_light` exist in the DB with no UI string. [unverified] whether they do anything.

## 10. Profiles ("My Exclusive Config")

- Named profiles in [DB `t_profile_data(name, status, app, type)`]: you have "My Exclusive Config 2–4" (data rows use profile 1).
- Profile import/export as XML (`Profile (*.xml)`).
- No profile-switch opcode is sent to the keyboard [C: none among the wired commands]. So profiles are **software-side**: switching re-sends that profile's settings [inferred]. The `app` column suggests per-application switching [unverified, no UI string found].

## 11. Not present

- **Knob / rotary encoder:** nothing in the app (no strings, no layout entry, no command). If the board has a knob, its behavior is fixed in firmware.
- **Side lights:** disabled for this model [X]; the hidden code path (`04 13` with modes `0x20–0x29`) is not exposed.
- **Onboard profile slots:** none found (see §10).

## Layout facts [X]

80 keys in 6 rows (Esc row with Del; Home and End on the right column; arrows; no PgUp/PgDn). For every key,
`key_index == light_index`, with LED indices 1–120. The full table is in `PROTOCOL.md`; the data is in `analysis/led-map.json`.
