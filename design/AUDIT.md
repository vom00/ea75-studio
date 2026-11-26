# Phase 1 audit: the app as it is before the design pass

Captured 2026-11-26 on branch `design-pass`, from baseline commit `a910da0`, in Demo mode.

- **Browser:** headless Chrome driven by playwright-core 1.58.2.
- **Accessibility scan:** axe-core 4.14.0, run at 1440 px on every page.
- **Screenshots:** [shots/baseline/](shots/baseline/), one per page at 1024 × 768 and 1440 × 900. Each is one window high, because the app scrolls inside `main`; the full-height views come in Phase 4.
- **Raw results:** [shots/baseline/report.json](shots/baseline/report.json).
- **Scripts:** [tools/shoot.mjs](tools/shoot.mjs) takes the screenshots and runs axe, [tools/probe.mjs](tools/probe.mjs) times the colour wheel, and [tools/sheet.mjs](tools/sheet.mjs) makes contact sheets.
- Timings come from headless Chrome drawing in software, so read them as relative. The frame rate on a real GPU was not measured [unverified].

## 1. AI-look tells

| Tell | Where | List |
|---|---|---|
| Near-black with one acid accent. The background is `#0e0f12` and amber `#f2b13b` is on every action, link, switch, slider fill, focus ring, selection ring, active nav bar, dirty dot and the marquee | `styles.css` tokens, every page | gen-2 |
| ALL-CAPS tracked eyebrows | Sidebar group titles LIGHTING, KEYBOARD, LIBRARY (`.nav-title`) | gen-2 |
| Middle-dot meta lines | "1u = 19.05 mm · 314 × 125 mm key area", "Nothing selected · 0/80 keys colored", "2 stops · applies to 80 keys" | gen-2 |
| Mono data labels | The scale line under every keyboard; the Device facts on Settings (hex and RGB stay mono, per the brief) | gen-2 |
| Icons standing in for arrows on buttons | "Read from keyboard" has →\|, and every Send button has a paper plane | gen-2 |
| Icon tiles | All 20 effect cards start with a rainbow or gradient chip | gen-1 |
| Glows | The busy bar (`box-shadow 0 0 12px` in the accent), the per-key bloom filter, the halo on the connection dot, the pulsing "live" dot | gen-1 |
| Generic system type | Segoe UI Variable everywhere, with no typeface that has a voice. It isn't Inter, but the effect is the same | gen-1 |
| Card in card | Every section is a bordered, rounded panel on near-black, with panels nested inside panels (palettes inside Color) | gen-1 |
| Template empty states | A dashed box with one grey line on Screen, Macros, Profiles, the Key mapping inspector and the Real-time layers | generic |

Not found: purple gradients, a centred hero with 3 cards, glass or backdrop blur, cream with serif and terracotta, zero-radius hairline grids.

## 2. axe-core: serious and critical issues

| Rule | Impact | Page | What |
|---|---|---|---|
| `color-contrast` | serious, ×9 | Effects | The "keys" tag on the selected effect card is `#8a919d` on `#3a3328`, which is 3.92:1 (4.5:1 needed). Also failing: `.field-label`, the "New palette", "Add" and "Delete" link buttons, and the palette names. The same widgets on other pages weren't flagged; axe skips nodes that are animating or overlapped, so they may fail there too [unverified] |
| `aria-required-children` | critical, ×1 | Screen | `.frames-strip` is `role="listbox"` but holds `<button>`s rather than `option`s |

Problems axe doesn't catch, found by tabbing through Per-key colors:

- The visual keyboard is a single `role="img"`. None of its 80 keys can be reached with Tab or the arrow keys, so painting, selecting and the Key mapping inspector are mouse-only.
- Removing a palette swatch is right-click only, and renaming a palette is double-click only.
- The "Demo mode: nothing is sent to a real keyboard." toast covers the bottom of the right column (the palettes) for several seconds.

## 3. Visual keyboard: slow or unclear spots

- **No visible brush.**
  - Paint and Erase both use the system crosshair cursor, with no colour on it.
  - The key about to be painted isn't highlighted.
  - Erase looks identical to Paint.
- **Keys don't read as keycaps.**
  - They are flat rounded rectangles with a sheen.
  - The legend sits top-left only. On screen it is about 10 px, and about 8 px on wide keys (Backspace, Shift, Caps) at 1440. At 1024 it is about 7 px.
  - Unlit keys are mid-grey on grey.
- **No underglow.** Colour is a per-key bloom from an SVG blur filter, which reads as a glow on the cap rather than light from under it. The case is a flat dark rectangle.
- **Selection, focus and "on" look alike.** All three are an amber ring or fill.
- **At 1024 the colour picker drops below the keyboard.** The wheel starts at 851 px in a 768 px window, so every colour change means scrolling between the colour and the keys. The 17 zone chips are below the fold as well.
- **Paint strokes miss frames.** Frame times while dragging along a row: median 15 ms, 95th percentile 26 ms, worst 36 ms, so some frames go over the 16.7 ms budget. Each painted key re-renders all 80 keys through React.
- **The glow layer has a cost.** Effects preview median frame: 13.3 ms with the glow, 10.8 ms with it hidden (relative only).
- **Endless loops with no pause control.**
  - The Effects preview loops forever with no pause button; the brief asks for one on any loop longer than 5 s.
  - The red "live" dot pulses forever.

## 4. Colour picker: slow or unclear spots

- **The brightness slider is the slowest control found.**
  - Each step redraws the whole wheel, pixel by pixel on the main thread, and re-renders the page.
  - Cost of the input handler alone: 16 ms per step on Screen, 31 ms on Effects, 36 ms on Per-key colors.
  - Waiting for the next frame took 100–700 ms per step in headless Chrome. Dragging stutters.
- **The brightness rail is a bare vertical bar** with no label or value.
- **Layout shifts inside the panel.** The "Recent" row appears after the first pick and pushes the palettes down about 58 px.
- **The eyedropper button sticks out** past the card's right edge at 1440 (x 1412, while the panel ends at 1411).
- **The fields aren't clear.**
  - Each R, G, B field is labelled by a single 9 px letter above it.
  - An invalid hex is silently ignored, with no error state.
- **Swatches have no feel and no clear state.**
  - Pressing one gives no feedback.
  - A selected swatch and a focused one look the same (amber ring).
- **Swatches are inconsistent between pages.** Effects shows 8 darkened preset swatches; Per-key colors has none.
- **Colour comes from three unconnected widgets:**
  - the wheel;
  - the current-colour square next to the tools, which isn't a button and can't open the picker;
  - the gradient editor.

## 5. Other pages and motion

- **Connect moment.**
  - The page content doesn't move: layout shift is 0 at both widths.
  - The top bar does change. "Not connected", "Connect" and "Demo mode" become "Demo keyboard" and "Disconnect", so the controls jump sideways.
- **Screen.** The disabled "Upload to keyboard" is a muddy brown (amber at low opacity), which reads as a colour rather than as disabled.
- **Macros, Profiles.** One small empty box at the top and an empty page below.
- **Settings.** Three columns of cards with unequal heights; dense.
- **Motion against the brief:**

  | Item | Now | Brief |
  |---|---|---|
  | Page transition | 160 ms, ease `[.2,.7,.2,1]` | `cubic-bezier(.16,1,.3,1)` |
  | Button press | scale 0.96 | 0.97 |
  | Icon button press | scale 0.9 | 0.97 |
  | Springs | stiff, no bounce | fits |
  | Reduced motion | MotionConfig `user` plus a CSS clamp | fits |
  | Grain | none | — |

- **Console.** No errors at either width.

## 6. Where the brief and the facts disagree

1. **Screen size.** The brief says 120 × 225. The keyboard's own config file, the captured upload and your look at the screen all say **135 × 240**. Phase 3b will use 135 × 240 unless you say otherwise. Import already has Fill, Fit and Stretch, with Fill as the default.
2. **Single Off.** The lighting packet carries one colour and the rainbow flag only (PROTOCOL.md §4, row `13`). Theme and Match screen will therefore go through the per-key path (mode `0x80` plus the `04 23` table). That gives fixed colours: keys won't go dark when pressed, unlike Single Off.
3. **The one-time ask.** It had been removed once all four kinds were verified on your keyboard. It is now **restored on the UI side**:
   - [app/src/components/firstSend.ts](../app/src/components/firstSend.ts) handles the ask; Send options, Send main layer, Send macros, Upload to keyboard and Load and send call it.
   - Each kind is asked once per browser.
   - Demo mode never asks (checked: no dialog, and the send goes through).
   - The ask itself was not shown with the real keyboard connected [unverified].
   - Clock sync isn't asked; the maker's app sends it at every start.
4. **Test count.** There are 61 unit tests, not 40, and all pass.
