# EA75 Max USB protocol (wired)

**Status (2026-11-26):** lighting, per-key, live colors read, live stream, clock, options, the top key layer,
macros and the screen upload are checked on your keyboard (**DEVICE**) and/or in the official app's own traffic
(**CAPTURE**). For options, key layer, macros and the screen upload our bytes equal the official app's
(`app/test/captured.test.ts`, `app/test/lib.test.ts`) and the keyboard accepted ours (§4.3, §4.4). The Fn layer
`04 27` and some key-entry types have not been seen in traffic (§9).

## Status tags

| Tag | Meaning |
|---|---|
| **OS** | Read from Windows' cached HID descriptor on your machine (`tools/hid-caps.ps1`) |
| **CODE** | Found in your `DeviceDriver.exe` by byte-level scan (`tools/opscan.mjs`, `callscan.mjs`, `ptrscan.mjs`; outputs in `analysis/static/`) |
| **PRIOR** | From [sonix-keyboard-studio](https://github.com/donglover69/sonix-keyboard-studio) (MIT): same OEM `DeviceDriver.exe` on the AULA F108 Pro, also `0C45:800A`. Agrees with our CODE results wherever both exist |
| **CAPTURE** | Sent by the official app itself, logged by a passive hook on its HID calls (`tools/hook/`, log in `analysis/captures/hook-session.jsonl`). Covers start-up, the lighting page (effects, arrows, its color polling), every option, top-layer remaps (a key, disabled, defaults), the Fn Momentary/Toggle switch, and one macro. Extracted cases: `app/test/fixtures/captured.json`. A second log, `analysis/captures/hook-screen.jsonl`, holds one screen upload (`app/test/fixtures/screen-upload.bin`) |
| **DEVICE** | Sent by our own tools to your keyboard and confirmed by its replies and read-backs (`analysis/phase3/PHASE3.md`, `analysis/phase5/`) |
| [unverified] | Inference that no evidence above settles |

## 1. Device identity

| | USB (wired) | 2.4G dongle |
|---|---|---|
| VID / PID | `0x0C45` (SONiX) / `0x800A` **OS** | `0x05AC` / `0x024F` (from `config.xml`; not plugged in) |
| Product string in config | `AULA EA75MAX` | `2.4G Dongle` |
| Control interface | `MI_03` **OS** | `MI_03` (`config.xml`); [PRIOR] usage page `FF60` |

### Interfaces seen by Windows (OS)

| Interface | Usage page / usage | Reports (bytes incl. report ID) | Role | WebHID |
|---|---|---|---|---|
| MI_00 | `0x0001` / `0x0006` Keyboard | in 9, out 2 (boot keyboard) | typing | blocked (protected) |
| MI_01 COL01 | `0x000C` / `0x0001` Consumer | in 3, ID 3 | media keys | n/a |
| MI_01 COL02 | `0x0001` / `0x0080` System | in 2, ID 2 | power keys | n/a |
| MI_01 COL03 | `0x0001` / `0x0006` Keyboard | in 16, ID 1 | NKRO typing | blocked |
| MI_01 COL04 | `0x0001` / `0x0002` Mouse | in 5, ID 6 | mouse-key actions | blocked |
| MI_01 COL05 | `0xFFFF` / `0x0001` | in 4, ID 5 (3 data bytes) | keyboard → app notifications (`mouse notify data: %02X…` **CODE**) | allowed |
| **MI_02** | **`0xFF68` / `0x0061`** | in 65, **out 4097**, no report ID | **screen data channel** | allowed |
| **MI_03** | **`0xFF13` / `0x0001`** | in 65, out 65, **feature 65**, no report ID | **command channel** | allowed |

"65 bytes" is Windows' length, including the report ID byte (0) that is not sent on the wire. So each packet carries **64 data bytes**.

`config.xml` names `MI_00` for USB, but MI_00 has no feature or vendor reports (**OS**). The app uses it only to match the device, then opens the vendor interfaces.

## 2. Transport (CODE)

- `DeviceDriver.exe` loads `hid.dll` at run time with exactly hidapi's function set. All HID I/O goes through four hidapi functions:
  - `hid_write` at 0x451130 (`WriteFile`)
  - `hid_read` at 0x451210 (`ReadFile`)
  - `hid_send_feature_report` at 0x451350 (`HidD_SetFeature`, its only use)
  - `hid_get_feature_report` at 0x4513F0 (`IOCTL_HID_GET_FEATURE` via `DeviceIoControl`, its only use)
- Those are called only from the app's transport block (0x44EDB0–0x44F7F5) and one notification reader (0x435160).

| App routine | What it does | Callers |
|---|---|---|
| `0x44EDB0` send+ack | SetFeature 64 bytes on MI_03, then GetFeature read-back | 41 |
| `0x44EFA0` stream | SetFeature for the `04 20` real-time stream | 6 |
| `0x44F280` read | `04 F5`, then repeated GetFeature | 1 |
| `0x44F1B0` page write | `hid_write` 4096-byte page on MI_02 | 1 (inside the screen upload function) |
| `0x44F4D0` dongle | `hid_write` on the 2.4G dongle | 16 |
| `0x435160` notify | `hid_read` | 1 |

- Delay: `layouts/rgb-keyboard.xml` sets `<cmd_delaytime value="35"/>`. [PRIOR] the app waits 35 ms before each packet.

## 3. Transaction framing (CODE)

Every wired write in the code has this shape:

```
04 18 00 00 00 00 00 00 00 00 …            begin
04 OP ARG 00 00 00 00 00 CNT_LO CNT_HI …   command header (CNT = number of data packets)
<CNT data packets, 64 bytes each>
04 02 00 …                                 commit
04 F0 00 …                                 apply (lighting, per-key, key remap only)
```

- Every header and data packet is a 64-byte feature report on MI_03 with report ID 0. Unused bytes are 0.
- `04 19` (macro begin) replaces `04 18` for macros. `04 F5` (readback) has no begin; its count byte is the number of
  packets the keyboard sends back (9) (**CAPTURE**).
- No checksum inside the packets. Single-packet payloads end with the trailer `AA 55`: at bytes 14–15 for lighting packets and bytes 62–63 for options and clock (**CODE**: stores of `AA 55` at those offsets before the send calls). Multi-packet tables put `AA 55` in their last two bytes [PRIOR].
- **Read-back (DEVICE, CAPTURE).** The official app does a GetFeature after every command packet, about 38 ms later. After data packets it reads back only for the clock; lighting, options, key-layer and macro data go out with no read-back. For a command packet the reply echoes `04 OP` and **byte 3 = `01` means accepted**, `00` refused. For a data packet the reply echoes the data. Our runner also reads back after lighting, per-key, options and layer data (harmless: DEVICE, every such read-back echoed the data), but not after macro or stream data.
- **The commit reply carries a checksum (DEVICE).** Bytes 4–5 of the `04 02` reply are the LE16 sum of every data byte the keyboard received in that transaction (lighting, per-key). It is 0 for clock and stream commits. Our runner compares it with the sum it sent and stops on a mismatch.
- **Pacing (CODE, CAPTURE).** `cmd_delaytime` is 35 ms; the capture shows about 38 ms before each read-back and before the next packet.

## 4. Command table

All opcodes below are the **complete set** of wired command headers the app builds (**CODE**: every call site of the three wired send routines).

| Op | R/W | Framing (CODE) | Data payload (PRIOR unless noted) | Code address | Status |
|---|---|---|---|---|---|
| `18` | — | begin | — | 0x4141e0 and others | CODE |
| `02` | — | commit | — | many | CODE |
| `F0` | — | apply after lighting / per-key / remap | — | 0x42b119, 0x434098, 0x44b8c9, 0x44bcd1, 0x418d34 | CODE |
| `13` | W | begin → `04 13`, CNT=1 → 1 data → commit → apply | `MODE R G B 0 0 0 0 RAINBOW BRIGHT SPEED DIR 0 0 AA 55`. MODE 1–19 effects, 0 = off. BRIGHT and SPEED 0–5. | 0x42b05e | **DEVICE**: all 20 modes acked with matching checksums; field order confirmed by the keyboard's echo (§4.1) |
| `13` (per-key mode) | W | same | `80 … [9]=BRIGHT … [14]=AA [15]=55` | 0x44b832 | **DEVICE** (commit checksum 0x0184) |
| `23` | W | begin → `04 23` CNT=9 → 9 data → commit → apply | 576 bytes: `[LED R G B]` × 144 by LED index; last 2 bytes `AA 55` | 0x44b99b | **DEVICE** (checksum 0x99CA; read-back matches) |
| `17` | W | begin → `04 17 01`, CNT=1 → 1 data → commit (no apply) | `00 01 ALTTAB ALTF4 WIN FNMODE SLEEP 00 RESPONSE … [62]=AA [63]=55` (§4.3) | 0x4141ff | **CAPTURE** (each field toggled in the official app) + **DEVICE** (acked, checksum 0x103) |
| `11` / `27` | W | begin → `04 11`/`04 27`, CNT=9 → 9 data → commit → apply | Whole layer (top / Fn): 4-byte entry at offset 4 × key index, all zero = default, `AA 55` at 574 (§4.3) | 0x4185dc | `11`: **CAPTURE** + **DEVICE** (acked, checksum 0x0FF). `27` (Fn layer): CODE + PRIOR |
| `19`, `15` | W | `04 19` → `04 15` CNT=pages → pages with no read-back, ~37 ms apart → commit (no apply) | Macro directory (100 × 4 bytes) + records (§4.3) | 0x42d63b, 0x42dab3 | **CAPTURE** + **DEVICE** (acked, checksum 0x330) |
| `28` | W | begin → `04 28`, CNT=1 → 1 data → commit | `00 01 5A YY MM DD hh mm ss 00 DOW … [62]=AA [63]=55` (clock; YY = year − 2000, DOW 0 = Sunday) | 0x423acd | **CAPTURE**: the official app sends exactly this at every start, e.g. `00 01 5A 1A 0B 19 10 27 25 00 03` = 2026-11-25 16:39:37, Wednesday. **DEVICE**: our `node cli/ea75.ts clock` was acked at every step (commit checksum 0) |
| `72` | W | begin → `04 72 ARG`, CNT=4 KiB pages → pages on **MI_02**, each answered on MI_02 → commit (no apply) | Header: frame count, per-frame delays (2 ms units), rest `FF`; frames from offset 256, RGB565 LE, 135 wide, rows top-down; padded with `FF` (§4.4) | 0x42306d; page writer 0x44f1b0 | **CAPTURE** + **DEVICE** (§4.4) |
| `20` | W | `04 20 … CNT=8` (acked) → 8 data packets, no read-back, 2 ms apart → `04 02` (acked). No begin, no apply | Live frame: 512 bytes of packed `[LED R G B]` entries (up to 128 keys). Shows at once, is not stored, stays until the next effect write | 0x427fb4, 0x432914 | **DEVICE** (§4.2) |
| `F5` | **R** | `04 F5 00 00 00 00 00 00 09` (CNT = 9 packets to come back) → echo → the first read repeats the echo → 9 GetFeature reads → `04 02` (acked) | The colors the LEDs show right now, `[LED R G B]` × 144 (not the stored per-key table) | 0x42ae16 (via the read routine) | **CAPTURE** (the official app polls it about every 165 ms) + **DEVICE**; without the count the keyboard stalls (§4.2) |

### 4.1 Lighting on the keyboard (DEVICE)

`node cli/hwtest.ts all` (results in `analysis/phase5/hw-results.json` and `.log`). Each mode was sent with color
`#FF8000`, rainbow off, brightness 5, speed 3, direction 0. The colors were then read twice with `04 F5`, about 2.9 s apart. Every
write was acked, and every commit checksum matched the data sent (it rises by 1 per mode number, 0x287 to 0x299;
Off is 0x0FF = `AA`+`55`).

| Mode | Name | What the read-back showed |
|---|---|---|
| 1 | Static | all 80 keys `FD 7F 00`, steady |
| 2 | Single On | all dark (lights a key when pressed; no key was pressed) |
| 3 | Single Off | all 80 keys `FD 7F 00`, steady (a pressed key goes dark) |
| 4 | Glittering | 70 keys lit, every key changed between reads |
| 5 | Fluttering | 33 lit, changing |
| 6 | Colourful | 80 lit in 37 colors: ignores the color, as its controls say |
| 7 | Breath | 80 lit in one dim orange, changing |
| 8 | Spectrum | 80 lit, one cycling hue (cyan at the time): ignores the color |
| 9 | Outward | 80 lit, changing |
| 10 | Scrolling | 80 lit, changing |
| 11 | Rolling | 80 lit, 77 changed |
| 12 | Rotating | 80 lit, changing |
| 13–15 | Explode, Launch, Ripples | all dark (react to key presses) |
| 16 | Flowing | 11 lit, changing |
| 17 | Pulsating | 45 lit, changing |
| 18 | Tilt | 41 lit, changing |
| 19 | Shuttle | 30 lit, changing |
| 0 | Off | all dark |

- **Color byte order:** the read-back of `R G B` = `FF 80 00` is `FD 7F 00`, so the effect and the `04 F5` table use the
  same order and the keyboard scales 255 to 253. Whether the LEDs physically show orange needs eyes [unverified].
- **Brightness** (Static, white): level 0 = off, then `2F`, `5F`, `8E`, `BE`, `FD`. Roughly linear, about 47 per level.
- **Direction (CAPTURE).** The official app's arrows send: Rolling ► `00`, ◄ `01`; Scrolling ▲ `02`, ▼ `03`. It
  offers only up and down for Scrolling, and picking Scrolling from the list sends the stored `00`. On the keyboard
  (DEVICE, `analysis/phase5/dir.json`) Scrolling kept a vertical hue gradient for all four values, and `00` moved it
  the same way as `03`, so `00` is a second "down". For the 2-way effects (Rolling, Rotating) `00` and `01` turn the
  hue opposite ways. The new app sends exactly the official values.

### 4.2 Timing rules (DEVICE)

- **Reads must announce their 9 packets (CAPTURE, DEVICE).** Our first `04 F5` header had no count. With it, the
  keyboard answered the closing `04 02` with status 0 and then refused every command for 1 to 2 s (a write 300 ms or
  1 s after the read was refused; 2 s or 3 s after, accepted). The capture showed the official app sends
  `04 F5 … 09`, gets its commit acked, and writes again about 37 ms later. With the count added, our read's commit is
  acked and a write 300 ms after the read was acked too (`analysis/phase5/afterread-fixed-300.json`). The 2.5 s wait
  our runner used as a workaround is gone. A refused write never changed the effect.
- **One app at a time.** The keyboard has one reply buffer. With the official app open and polling colors, a command
  from us got the reply meant for the official app's packet (DEVICE: `04 18` answered `04 02 00 01`). Our runner then
  stops, so nothing half-sent reaches the keyboard. Close the official app before using the new one.
- **Stream rate.** `node cli/hwtest.ts streamcheck` sent bursts of 20 frames, each key a different color, and read
  the last frame back (`analysis/phase5/streamcheck*.json`). With our pacing (5 ms before the header, the commit and
  their read-backs; 2 ms between the 8 data packets, as in the code) and precise waits, a frame takes **about 71 ms,
  so about 14 frames a second**. All 9 bursts read back with 0 wrong keys, including with 1 ms and 0 ms between data
  packets. With 1 ms waits around the header and commit, frames took 61 ms (2 ms data spacing) and 48 ms (1 ms),
  and then the keyboard refused a frame (status 0). So about 14 fps is a safe ceiling. With Node's default timers on
  Windows (about 15.6 ms ticks) a frame takes about 186 ms. The app keeps the 5 / 2 ms pacing and skips a refused
  frame instead of stopping. Frame time in Chrome on the real keyboard was not measured [unverified].

### 4.3 Options, key layers and macros (CAPTURE, DEVICE)

Each setting below was changed once in the official app while the hook logged its traffic. `app/cli/capture-extract.ts`
pulls the 19 resulting transactions into `app/test/fixtures/captured.json`, and `app/test/captured.test.ts` checks that
our builders produce every one of those packets byte for byte (all pass). Then `node cli/hwtest.ts config` sent our own
packets for the settings the keyboard already had, the same bytes as the official app's last send, so nothing changed.
All were acked, and each commit checksum equals the sum of the data we sent: options 0x103, top layer 0x0FF, macros
0x330 (`analysis/phase5/config.json`).

**Options data (`04 17 01`)**

| Byte | Meaning | Evidence |
|---|---|---|
| 0–1 | `00 01` | CAPTURE |
| 2 | Disable Alt+Tab (1 = on) | CAPTURE |
| 3 | Disable Alt+F4 (1 = on) | CAPTURE |
| 4 | Disable Win key (1 = on) | CAPTURE |
| 5 | Fn mode: 0 = Momentary, 1 = Toggle (the official app has this switch on its key mapping page) | CAPTURE; what Toggle does when typing [unverified] |
| 6 | Sleep: 0 = No Sleep, 1 = 1 min | CAPTURE; 2 = 5 min, 3 = 30 min by menu order [unverified] |
| 8 | Key response: 1 = level 1, 2 = level 2 | CAPTURE; 3–5 by menu order [unverified] |
| 62–63 | `AA 55` | CAPTURE |

The untried sleep and response values were left alone because their menu items open on top of the official app's
Reset Keyboard and Factory Reset buttons, and a missed click there would send a BLOCKED command.

**Key layer entries (`04 11`).** One 4-byte entry at offset 4 × key index (the index in §5). All zero = the key's
default.

| Action | Entry | Evidence |
|---|---|---|
| Default | `00 00 00 00` | CAPTURE |
| Key, with modifiers | `02 MODS CODE 00`, CODE = HID usage (right Alt, index 95, as Pause = `02 00 48 00`) | CAPTURE |
| Disabled | `05 03 00 00` | CAPTURE |
| Mouse, media, macro, multi-key | prior art, see `app/src/protocol/keycodes.ts` | [unverified] |

**Macros (`04 19` begin, `04 15` data).** The data is one image: a directory of 100 entries `[offset LE16, 00, 00]`
(unused = all zero), then the records, starting at byte 400. A record is `[COUNT LE16, 6 × 00]`, where COUNT is twice
the number of steps (one "A down, A up" macro has 4), then 8 bytes per step: `00 00 CODE TYPE DELAY_LE16 00 50`. TYPE
is `B0` key down and `30` key up (CAPTURE); `90` / `10` for mouse buttons is prior art [unverified]. The image ends in
`AA 55` on a whole number of 64-byte pages (8 pages for one short macro). Deleting a macro in the official app sent
nothing to the keyboard. Your keyboard still holds the test macro the capture wrote (A down, A up); no key points
to it, so it never plays.

### 4.4 Screen upload (CAPTURE, DEVICE)

**Capture.** `analysis/captures/screen-test.gif` (written by `app/cli/screen-test-image.ts`: two 135 × 240 frames of
red, green, blue and yellow quadrants with a white corner mark, 100 and 250 ms) was imported on the official app's TFT
Screen page and sent with "Upload to keyboard" while the hook ran. `app/cli/screen-capture.ts` rebuilds the upload from
the log, saves it as `app/test/fixtures/screen-upload.bin` and renders its frames to
`analysis/captures/screen-upload-frame1.png` and `-frame2.png`. What the official app sent:

- `04 18` (acked) → `04 72 0B 00 00 00 00 00 20` (acked; CNT = 0x20 = 32 pages) → 32 output reports of 4096 bytes on
  MI_02 (report ID 0) → `04 02` (acked, checksum 0). No `04 F0`.
- The pages went out about 145 ms apart (the first took about 290 ms). After each page the official app reads MI_02,
  and each read returned data. The hook couldn't copy the buffer, but it only reaches that code when a read returns
  bytes. The sister project says the stock app waits up to 300 ms for this answer.
- The data: byte 0 = 2 frames, byte 1 = `32` (100 ms in 2 ms units), byte 2 = `7D` (250 ms), bytes 3–255 `FF`. From
  byte 256 the frames follow one after another as RGB565 little-endian (red = `00 F8`), 135 pixels per row, rows from
  the top. 1216 bytes of `FF` fill the last page. The rendered frames are the GIF exactly.
- Our encoder builds the same 131,072 bytes for the same frames (`app/test/lib.test.ts`). Before the capture it put
  `00` in header bytes 3–255; that was the only difference, now fixed.

**Ours on the keyboard** (`node cli/hwtest.ts screen`, `analysis/phase5/screen.json`). One frame of horizontal bands,
red, green, blue and yellow from the top with a white mark top-left, sent with ARG `01`. Begin, header and commit were
acked (commit checksum 0), and every one of the 16 pages was answered with `01 5A 02 00 00 00 00 00`. The upload took
2.8 s, about 175 ms per page. You looked at the screen afterwards: it showed the four bands with red at the top, so
rows run top-down on the real screen as sent.

**ARG.** The official app sent `0B`. It had 10 saved animations and the uploaded one was the 11th in its list, so the
byte looks like the list position. The screen has one animation slot (`gif_count="1"`), and the keyboard accepted
`01` as well; what it does with the byte is [unverified]. The new app sends `01`, as the sister project does.

### Read vs write

- **Reads:** `04 F5` (live per-key colors), the read-back after each packet, and notifications on MI_01 COL05.
- **No read command exists for the current effect, brightness, speed, options, remaps or macros.** The official app keeps those in its SQLite DB. The new app must therefore keep its own record and treat the keyboard as write-mostly.
- **Writes:** everything else in the table.

## 5. Per-key LED index map (from the official layout file)

80 keys. `key_index == light_index` for every key. Indices are sparse within 1–120 (one numbering shared with bigger boards), so the app must use the table below, not compute an index from row and column.
Source data: `analysis/led-map.json`. The indices match the F108 Pro LED map in the OpenRGB fork from [OpenRGB issue 5253](https://gitlab.com/CalcProgrammer1/OpenRGB/-/issues/5253) for every key I checked: Esc=1, \`=19, Tab=37, Caps=55, LShift=73, LCtrl=91, Backspace=103, `\`=67, Enter=85, Del=119, Home=117, End=120, and the arrows 99–102.

| Row | Col | Key | HID usage | LED index (dec / hex) |
|---|---|---|---|---|
| 0 | 0 | `Esc` | 0x29 | 1 / 0x01 |
| 0 | 1 | `F1` | 0x3A | 2 / 0x02 |
| 0 | 2 | `F2` | 0x3B | 3 / 0x03 |
| 0 | 3 | `F3` | 0x3C | 4 / 0x04 |
| 0 | 4 | `F4` | 0x3D | 5 / 0x05 |
| 0 | 5 | `F5` | 0x3E | 6 / 0x06 |
| 0 | 6 | `F6` | 0x3F | 7 / 0x07 |
| 0 | 7 | `F7` | 0x40 | 8 / 0x08 |
| 0 | 8 | `F8` | 0x41 | 9 / 0x09 |
| 0 | 9 | `F9` | 0x42 | 10 / 0x0A |
| 0 | 10 | `F10` | 0x43 | 11 / 0x0B |
| 0 | 11 | `F11` | 0x44 | 12 / 0x0C |
| 0 | 12 | `F12` | 0x45 | 13 / 0x0D |
| 0 | 13 | `del` | 0x4C | 119 / 0x77 |
| 1 | 0 | `~`` | 0x35 | 19 / 0x13 |
| 1 | 1 | `!1` | 0x1E | 20 / 0x14 |
| 1 | 2 | `@2` | 0x1F | 21 / 0x15 |
| 1 | 3 | `#3` | 0x20 | 22 / 0x16 |
| 1 | 4 | `$4` | 0x21 | 23 / 0x17 |
| 1 | 5 | `%5` | 0x22 | 24 / 0x18 |
| 1 | 6 | `^6` | 0x23 | 25 / 0x19 |
| 1 | 7 | `&7` | 0x24 | 26 / 0x1A |
| 1 | 8 | `*8` | 0x25 | 27 / 0x1B |
| 1 | 9 | `(9` | 0x26 | 28 / 0x1C |
| 1 | 10 | `)0` | 0x27 | 29 / 0x1D |
| 1 | 11 | `_-` | 0x2D | 30 / 0x1E |
| 1 | 12 | `+=` | 0x2E | 31 / 0x1F |
| 1 | 13 | `Backspace` | 0x2A | 103 / 0x67 |
| 1 | 14 | `home` | 0x4A | 117 / 0x75 |
| 2 | 0 | `Tab` | 0x2B | 37 / 0x25 |
| 2 | 1 | `Q` | 0x14 | 38 / 0x26 |
| 2 | 2 | `W` | 0x1A | 39 / 0x27 |
| 2 | 3 | `E` | 0x08 | 40 / 0x28 |
| 2 | 4 | `R` | 0x15 | 41 / 0x29 |
| 2 | 5 | `T` | 0x17 | 42 / 0x2A |
| 2 | 6 | `Y` | 0x1C | 43 / 0x2B |
| 2 | 7 | `U` | 0x18 | 44 / 0x2C |
| 2 | 8 | `I` | 0x0C | 45 / 0x2D |
| 2 | 9 | `O` | 0x12 | 46 / 0x2E |
| 2 | 10 | `P` | 0x13 | 47 / 0x2F |
| 2 | 11 | `{[` | 0x2F | 48 / 0x30 |
| 2 | 12 | `}}` | 0x30 | 49 / 0x31 |
| 2 | 13 | `\|\` | 0x31 | 67 / 0x43 |
| 2 | 14 | `end` | 0x4D | 120 / 0x78 |
| 3 | 0 | `CapsLock` | 0x39 | 55 / 0x37 |
| 3 | 1 | `A` | 0x04 | 56 / 0x38 |
| 3 | 2 | `S` | 0x16 | 57 / 0x39 |
| 3 | 3 | `D` | 0x07 | 58 / 0x3A |
| 3 | 4 | `F` | 0x09 | 59 / 0x3B |
| 3 | 5 | `G` | 0x0A | 60 / 0x3C |
| 3 | 6 | `H` | 0x0B | 61 / 0x3D |
| 3 | 7 | `J` | 0x0D | 62 / 0x3E |
| 3 | 8 | `K` | 0x0E | 63 / 0x3F |
| 3 | 9 | `L` | 0x0F | 64 / 0x40 |
| 3 | 10 | `:;` | 0x33 | 65 / 0x41 |
| 3 | 11 | `"'` | 0x34 | 66 / 0x42 |
| 3 | 13 | `Enter` | 0x28 | 85 / 0x55 |
| 4 | 0 | `Shift_L` | 0xE1 | 73 / 0x49 |
| 4 | 2 | `Z` | 0x1D | 74 / 0x4A |
| 4 | 3 | `X` | 0x1B | 75 / 0x4B |
| 4 | 4 | `C` | 0x06 | 76 / 0x4C |
| 4 | 5 | `V` | 0x19 | 77 / 0x4D |
| 4 | 6 | `B` | 0x05 | 78 / 0x4E |
| 4 | 7 | `N` | 0x11 | 79 / 0x4F |
| 4 | 8 | `M` | 0x10 | 80 / 0x50 |
| 4 | 9 | `,<` | 0x36 | 81 / 0x51 |
| 4 | 10 | `.>` | 0x37 | 82 / 0x52 |
| 4 | 11 | `/?` | 0x38 | 83 / 0x53 |
| 4 | 13 | `Shift_R` | 0xE5 | 84 / 0x54 |
| 4 | 14 | `↑` | 0x52 | 101 / 0x65 |
| 5 | 0 | `Ctrl_L` | 0xE0 | 91 / 0x5B |
| 5 | 1 | `Win_L` | 0xE3 | 92 / 0x5C |
| 5 | 2 | `Alt_L` | 0xE2 | 93 / 0x5D |
| 5 | 6 | `Space` | 0x2C | 94 / 0x5E |
| 5 | 9 | `Alt_R` | 0xE6 | 95 / 0x5F |
| 5 | 10 | `Fn` | 0xAF | 96 / 0x60 |
| 5 | 11 | `Ctrl_R` | 0xE4 | 98 / 0x62 |
| 5 | 12 | `←` | 0x50 | 99 / 0x63 |
| 5 | 13 | `↓` | 0x51 | 100 / 0x64 |
| 5 | 14 | `→` | 0x4F | 102 / 0x66 |

## 6. BLOCKED: never sent, refused in code

| Function | Why blocked | What we know |
|---|---|---|
| **Firmware update** | Your rule | App downloads `FirmwareUpdateTool.zip` to `%s\temp\` and runs `FirmwareUpdateTool.exe` (**CODE** strings). No flashing code in the wired send paths. `layouts/…xml` has `firmware version="120" file="" url=""`. |
| **Driver update** | Your rule (runs downloaded code) | Downloads `Keyboard-Software-Setup.zip` / `.exe` (**CODE** strings) |
| **Bootloader / DFU / IAP** | Your rule | No such opcode among the wired commands (**CODE**). Lives in the external update tool [unverified]. |
| **Reset Keyboard** | Clears all keyboard data [L 165] | Command **not located**. It is not one of the wired opcodes, so it is either a sequence of default writes or a dongle-path command. [unverified] |
| **Factory Reset** | Clears all data [L 167] | Same as above. [PRIOR] on the F108 Pro the hardware combo is Fn+Esc held 3 s. |
| Any opcode not in §4 | Unknown effect; [PRIOR] warns some opcodes may reset the firmware or enter the bootloader | — |
| `13` with modes `0x20–0x29` ("side light") | Not used on this model (`sidelight="0"`) | **CODE** path 0x434012 |

The new app sends only the opcodes in §4 (an allowlist). It refuses everything else, and refuses anything resembling the rows above even if asked.

## 7. 2.4G dongle (not used by the new app yet)

Separate transport (`hid_write`, 16 call sites, **CODE**). Header stores at those sites include:
`20 01` (battery, [PRIOR] reply byte 3 = percent), `05 10`, `05 01`, `1F`, `0F`, and a clock packet with `5A` / `AA 55`.
[PRIOR] format: 33-byte output reports on usage page `FF60`, with a byte-sum checksum in the last byte. **[unverified]**, out of scope until wired works.

## 8. Settled since the first draft

| Question | Answer | Evidence |
|---|---|---|
| Does the app send anything on connect? | Only the clock (`04 28`), no handshake and no read | CAPTURE |
| Lighting: color order, brightness / speed encoding | R G B; 0–5 as plain numbers | DEVICE (§4.1) |
| Reply echo and status byte | Echo `04 OP`, byte 3 = `01` accepted, `00` refused | DEVICE, CAPTURE |
| Commit reply | Bytes 4–5 = LE16 sum of the data bytes received | DEVICE |
| Per-key table and `0x80` mode packet | As in §4; read-back matches what was written | DEVICE |
| Clock packet | As in §4 (`5A` marker, YY MM DD hh mm ss, DOW) | CAPTURE |
| Live stream | `04 20` works, shows at once, is not stored | DEVICE (§4.2) |
| Read framing and the "quiet time" | `04 F5` carries CNT = 9; without it the keyboard stalls for 1–2 s | CAPTURE, DEVICE (§4.2) |
| Direction values | Rolling ► 0, ◄ 1; Scrolling ▲ 2, ▼ 3 (0 also scrolls down) | CAPTURE, DEVICE (§4.1) |
| Options layout | Alt+Tab, Alt+F4, Win, Fn mode, sleep, response at bytes 2–6 and 8 | CAPTURE, DEVICE (§4.3) |
| Key-layer entries | default, key + modifiers, disabled | CAPTURE, DEVICE (§4.3) |
| Macro image | directory, record and step layout; key down/up types | CAPTURE, DEVICE (§4.3) |
| Screen upload | header (`FF` after the delays), RGB565 LE rows of 135 from the top, one answer per page, no apply | CAPTURE, DEVICE (§4.4) |

## 9. Still open

1. **Screen:** what the `04 72` ARG byte and the page answer `01 5A 02` mean. (The picture itself shows correctly, §4.4.)
   [unverified]
2. **Fn layer `04 27`** and the **mouse, media, macro and multi-key** entry types: not in the capture. [unverified]
3. **Option values not clicked:** sleep 5 / 30 min, response levels 3–5 (§4.3), and what Fn Toggle does. [unverified]
4. **Macro play modes** (once, repeat, while held) and mouse steps: not in the capture. [unverified]
5. **Physical colors:** the read-back matches what was sent, but nobody has looked at the LEDs to confirm, say, that
   `FF 80 00` shows orange. [unverified]
6. **2.4G receiver:** whether settings work through it, and the battery request `20 01`. [unverified]
7. **Reset / factory reset:** command not located (and blocked anyway, §6).
