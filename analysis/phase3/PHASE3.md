# Phase 3: first sends to the keyboard (2026-11-25)

Tool: `app/cli/ea75.ts` (node-hid, same protocol modules as the web app). Every packet passed the allowlist guard first.
Raw acks are quoted below; the JSON files in this folder are the 04 F5 readbacks.

| # | Command | Sent | Keyboard reply | Verified by |
|---|---|---|---|---|
| 1 | Read live colors `04 F5` | read only | echo `04 F5 00 01` (data follows), 9 × 64-byte table, 142 entries `[idx R G B]`; closing `04 02` answered `04 02 00 00` | Two reads identical (`table-before.json`) |
| 2 | Per-key mode `04 13` + `80 … [9]=05 … AA 55` | begin, header, data, commit, apply | every step acked (`byte 3 = 01`); commit `04 02 00 01 84 01` | commit bytes 4–5 = 0x0184 = sum of the data bytes sent |
| 3 | All keys `#00B4FF` via `04 23` (9 packets) | begin, header CNT=9, 9 data, commit, apply | commit `04 02 00 01 CA 99` | sum of the 576 table bytes = 0x99CA; readback: all 80 keys `00 B2 FD` (keyboard scales 255→253) |
| 4 | Restore table (`table-before.json`) | `04 23` only | commit `04 02 00 01 53 B3` | acked + checksum |
| 5 | Restore effect: SingleOff (3), rainbow on, brightness 5, speed 5, dir 0 | `04 13` | data echo `03 22 2A FE 00 00 00 00 01 05 05 00`; commit `… 57 02` | checksum 0x0257 = data sum; readback changed from the test color to SingleOff's random colors |
| 6 | Live frame `04 20` CNT=8, all keys `#FF0000` | header (ack), 8 data (no ack, 2 ms), commit | `04 20 00 01`, commit `04 02 00 01 00 00` | readback all `FF 00 00`, still red 3 s later (no timeout) |
| 7 | Restore effect again (as 5) | `04 13` | acked, checksum 0x0257 | readback back to SingleOff colors |

## What this established

- Transport: 64-byte feature reports on MI_03 (`FF13`), report ID 0, read-back after each packet. **DEVICE**
- Ack: reply byte 3 = `01`. The commit reply carries a LE16 sum of all data bytes the keyboard received in that
  transaction (bytes 4–5) for lighting/per-key writes, 0 for clock and stream. **DEVICE**
- `04 F5` returns the colors the current effect is showing (not a stored table): re-applying SingleOff+rainbow deals
  new random colors; a live frame shows up in it immediately. **DEVICE**
- Live stream `04 20` needs no mode switch and persists until the next effect write. **DEVICE**

## Side effect to know about

Step 3–4 rewrote the keyboard's stored per-key (custom) table. Its earlier contents could not be read (04 F5 shows the
running effect, not the stored table), and the official app's database has no saved User Lighting scheme. It now
holds the colors from `table-before.json`. This is only visible if the keyboard is switched to its per-key mode.

## Not verified here

- The physical color you saw (the readback returns what was written; it cannot prove the LEDs show R, G, B in that
  order). Prior art for the same OEM driver uses `[idx R G B]`.
