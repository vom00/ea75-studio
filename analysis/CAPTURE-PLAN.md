# USB capture plan (Phase 2)

Goal: record what the official app sends while you change settings, so every packet layout in `PROTOCOL.md`
moves from CODE/PRIOR to CAPTURE. Only the official app talks to the keyboard during this; Claude sends nothing.

## A. Install the capture tools (one time, needs your approval)

USBPcap is a kernel filter driver, so Windows will ask you to approve it. Run these in a PowerShell window:

```powershell
winget install --id WiresharkFoundation.Wireshark --exact
```

```powershell
winget install --id desowin.USBPcap --exact
```

Restart Windows afterwards; USBPcap only attaches to the USB hubs after a reboot. Then tell Claude, who will find which
USBPcap hub your keyboard is on and give you a single capture command that records only the keyboard.

## B. Before you start

- Keep the keyboard on the **USB cable**.
- Note what your lighting looks like now. The app's database says: **SingleOff, Colorful (rainbow) on, brightness 5, speed 5**.
- Fully close the official app (tray icon → Exit), so its startup traffic is captured too.

## C. Clicks (wait about 5 seconds after each numbered step)

Start the capture command first, then:

1. Open **EA75MAX Driver**. Wait until it shows the keyboard as connected.
2. **Lighting Mode** tab: click **Static**.
3. Still on Static: turn **Colorful** off, then click the **first preset color swatch**.
4. Drag **Lighting Brightness** all the way left (0), wait, then all the way right (5).
5. Click **Rolling**. Drag **Lighting Speed** all the way left, wait, then all the way right.
6. Still on Rolling: click the **left** direction arrow, wait, then the **right** arrow.
7. **User Lighting** tab: create a new scheme, color **Esc** one color and **F1** another, and click **Apply** (or Save, whichever applies it to the keyboard).
8. **Real-time Lighting** tab: open it, wait 5 s, then switch to another tab.
9. **Music Rhythm** tab: open it, play any audio for about 5 s, then stop the audio and leave the tab.
10. **System Settings**: change **Sleep Time** from 1min to **5min**, wait, then back to **1min**.
11. **System Settings**: tick **Disable Windows Key**, wait, then untick it.
12. **Custom Key** tab (top layer): set **Right Ctrl** to **Disable Key** and apply. Then set it back to **Default Key** and apply.
13. **TFT Screen** tab: click **Time Syns** (time sync) once. Do **not** upload an animation.
14. **Restore your lighting:** Lighting Mode → **SingleOff**, Colorful **on**, brightness **5**, speed **5**.
15. Exit the official app from the tray icon, then stop the capture.

If a step doesn't match the app (a control is missing or named differently), skip it and tell Claude which one.

## D. Do NOT click during the capture

- **Reset Keyboard**, **Factory Reset**
- **Firmware Update**, **Driver Update**, or any "Upgrade" prompt
- **Upload to keyboard** on the TFT screen (optional later: it replaces the stored animation and takes minutes)
- Macro recording (optional later)

## E. After the capture

Claude decodes the file with `tshark` (read-only), writes the confirmed byte layouts into `PROTOCOL.md`, and stops
for your review. Nothing is sent to the keyboard until you approve Phase 3.
