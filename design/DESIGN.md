# EA75 Studio: design system

The structure follows Refero's style sheets (its Raycast page): colour roles, type scale, surfaces, components,
motion, then do's and don'ts. No values were taken from it.

The look comes from the keyboard's own world. That means:

- the keycaps and their legends;
- the light the board throws onto the desk;
- the knob;
- the little screen.

The chrome stays quiet. The only bright colour on screen is the keyboard's light, plus one accent in Direction A.

There are **two directions** to choose from. Both use the same layout and components but different tokens and control shapes:

- **A, Keycap:** a light grey PBT set. The controls are keycaps, and one cobalt "accent key" marks the action.
- **B, Underglow:** a graphite desk at night. There's no accent colour; colour comes only from the board's light, and the main action is a pale key face.

The mockups are [directions/a-keycap.html](directions/a-keycap.html) and [directions/b-underglow.html](directions/b-underglow.html), and the screenshots are in [shots/directions/](shots/directions/).
[tools/directions.mjs](tools/directions.mjs) builds both mockups from the real key layout.

## 1. Colour

All contrast ratios below were computed from the hex values (WCAG 2.1). Body text needs 4.5:1.

### A, Keycap

| Role | Hex | Used for | Contrast |
|---|---|---|---|
| Desk | `#e3e5e8` | Page background, 3.5% grain | ink 13.96, muted 4.79 |
| Shell | `#eceef1` | Top bar, sidebar, the control rail | ink-2 8.43, muted 5.21, accent text 6.26 |
| Key face | `#f7f8f9` | Every keycap control's top | legend 12.64, muted 5.69 |
| Skirt | `#c9ced5` | The keycap's lower edge (a 2–5 px inset at the bottom) | — |
| Line | `#d3d7dc` | 1 px edges, dividers | — |
| Ink | `#17191c` | Headings, values | — |
| Ink 2 | `#3f444c` | Body text, labels | — |
| Muted | `#5d636d` | Help text, "Not sent" | — |
| **Accent key** | `#2447d0`, skirt `#1a349c` | The one primary action, the chosen effect or step, focus ring, text buttons | white on it 7.27 |
| OK / error | `#1d7a4b` / `#c0262d` | Status only, always with words | — |

### B, Underglow

| Role | Hex | Used for | Contrast |
|---|---|---|---|
| Desk | `#1e2025` | Page background, 4.5% grain. Graphite, not near-black | text 14.17, muted 5.48 |
| Slab | `#26292f` | The control rail | text-2 7.74, muted 4.90 |
| Raised | `#30333a` | Buttons, the active nav item, knob caps | text 10.99 (**muted only 4.25, so never put muted text here**) |
| Screen | `#121316` | The effect list, drawn as the keyboard's little screen | muted 6.24 |
| Line | `#383c44` | 1 px edges, dividers | — |
| Text / Text 2 / Muted | `#eeeff1` / `#b9bdc5` / `#9096a0` | Headings / body / help | — |
| **Key face** | `#e8e9ec`, skirt `#b5b8bf` | The primary action, selected segments, switches that are on | ink on it 14.65 |
| Backlight | `#f4f2ee` | Focus ring, knob arc and ticks, the selected row on the screen | dark text on it 16.33 |
| OK / error | `#4fd18b` / `#ff6b6b` | Status only, always with words | — |

## 2. Type

There are three roles, using fonts that ship with Windows; nothing is downloaded.

| Role | A, Keycap | B, Underglow | Notes |
|---|---|---|---|
| UI text | Bahnschrift 400 / 600 | Segoe UI Variable Text 400 / 600 | A's whole UI reads like keycap labels; in B the chrome stays quiet |
| Display and legends | Bahnschrift 600 | Bahnschrift 600 SemiCondensed (`wdth` 88) | Bahnschrift is a DIN typeface, the kind used for printed key legends |
| Values | Cascadia Mono 500 | Cascadia Mono 500 / 600 | Hex, R G B, levels, counts. Nothing else is mono |

| Name | Size / line height | Weight | Used for |
|---|---|---|---|
| Page title | 30–31 / 1.1 | 600 | One per page |
| Section | 15 / 1.3 | 600 | "Effect", "Controls", "Colour" |
| Body | 14–14.5 / 1.45 | 400 | Descriptions, labels |
| Help | 12.5 / 1.4 | 400 | Muted lines under a control |
| Legend | 15 (wide keys 12.5) on the keyboard drawing | 600 | At 1024 the keyboard spans the full width (about 800 px), so legends come out at about 11.5 px and wide-key legends at about 9.6 px (worked out from the drawing's scale) |
| Value | 13.5 (knob value 22) | 500 / 600 | Mono |

Sentence case everywhere. Nothing is uppercase except the legends printed on keys.

## 3. Space, radius, surfaces

- **Spacing:** a 4 px base. Gaps run 6 / 8 / 12 / 18–22 / 26–32 px, and the page is padded 26 × 30 px.
- **Radii:**

  | Element | Radius |
  |---|---|
  | Keycap control | 7–9 px |
  | Input | 7–8 px |
  | Rail | 14 px (A), 16 px (B) |
  | Keyboard case | 20 px (in SVG units) |
  | Swatch | A: 7 px keycaps; B: round, like LEDs |

- **Surfaces:** one level only. The page is the desk, the keyboard sits on it, and the control rail is one slab beside it. Never put a card inside a card.
- **Grain:** under 5%, on the desk only (SVG `feTurbulence`, made locally).
- **Shadows:**
  - A uses only keycap skirts (inset bottom edges) plus 1 px lines.
  - B uses only the skirt on the key-face button.
  - Neither has drop shadows or glows on controls.

## 4. The keyboard drawing (shared)

- **Drawn to scale** from `layout.ts` (1u = 19.05 mm). Shift legends sit bottom-left and main legends top-left, as printed.
- **Keycap with a lit skirt:**
  - the full key rectangle is the skirt in the LED colour (A: lightened, B: over dark plastic);
  - a smaller top face sits on it;
  - the legend goes on the top face (A: dark ink, B: the LED colour lightened, shining through).
- **Light between the keys:** one blurred copy of all key colours behind the caps, inside the plate.
- **Underglow:** a second blurred copy, offset 26–34 px down and outside the case, at 40–55% opacity. It is the only glow in the app.
- **Performance (Phase 3):** draw both blurred layers into one canvas no larger than 128 × 52 px, scaled up with a CSS blur, instead of 80 SVG filter elements. DPR is capped at 2. Animation writes go straight to the DOM in `requestAnimationFrame`, not through React.
- **States:**

  | State | Look |
  |---|---|
  | Hover (with a tool) | The key's top face lifts 1 px, and the brush colour shows on the face at 60% |
  | Selected | A 3 px ring on the top face (A: accent, B: backlight) |
  | Focused | Ring plus offset outline |
  | Locked | Diagonal hatch on the face |

## 5. Components

| Component | A, Keycap | B, Underglow |
|---|---|---|
| Primary button | Accent keycap, white legend, 4 px dark skirt | Pale key face, dark legend, 3 px skirt |
| Secondary button | Grey keycap | Raised graphite |
| Text button | Accent text | Text with a muted underline |
| Effect picker | 20 keycaps in 5 columns (4 at 1024). The chosen one is the accent key, pressed 3 px. "reacts to keys" is a front legend | The keyboard's screen: a dark inset list in 3 columns (2 at 1024). The chosen row is shown inverted in backlight |
| Brightness, speed (0–5) | Six keycaps, 0 to 5, mono | A knob with six detents, a 270° arc, and the value in mono at the centre. It is a `slider`: arrows step, Home and End go to the ends, and dragging turns it |
| Direction | Inverted-T arrow cluster | A row of four keys |
| On / off | "Lock keys" with a status LED dot, like Caps Lock | Switch: graphite when off, key face when on |
| Swatches | Small keycaps | Round LEDs |
| Recent colours | 8 fixed slots, with empty ones drawn as outlines, so nothing moves when a colour is added | Same |
| Colour wheel | The disc is drawn once. Shade is a black layer over it at opacity 1 − v, so the shade rail never redraws pixels | Same |
| Focus | 2 px accent outline, offset 2 px | 2 px backlight outline, offset 2 px |

## 6. Motion

| Token | Value |
|---|---|
| Ease | `cubic-bezier(.16,1,.3,1)` (ease-out) for every tween |
| Durations | Press 120 ms, state change 180 ms, entrance 240 ms; every duration stays under 300 ms |
| Exits | 0.7 × the entrance (about 170 ms) |
| Press | Scale 0.97, plus a 1–2 px drop with the skirt shrinking (A), or a 1 px drop (B) |
| Stagger | 40 ms per item (range 30–70) |
| Spring | Bounce 0.15 or less, only on the nav marker, the segment thumb and the switch knob |
| Entrances | One per page: the keyboard fades in and rises 8 px. Nothing else enters |
| Numbers | Levels and counts roll digit by digit (a rolling counter in 180 ms), without changing width |
| Loops | Anything that loops longer than 5 s, such as the effect preview or the live dot, has a visible "Pause preview" control |
| Reduced motion | Crossfades only (opacity 150 ms), no movement, no loops; the preview shows a still frame |
| Paint | 60 fps target: transforms and opacity only, no layout during drags |

## 7. Do and don't

**Do**

- Let the keyboard be the brightest thing on the page; the chrome stays grey.
- Keep one primary action per page, top right of the heading.
- Write values in mono: hex, R G B, 0–5 levels, counts.
- Reserve space for anything that appears later (recents, status, the connection label), so connecting moves nothing.
- Give every keyboard key a focus stop through roving tabindex.
  - Arrows move between keys.
  - Enter paints, or selects with the Select tool.
  - Escape clears the selection.

**Don't**

- Don't put glows, glass or blur on controls; the only glow is under the keyboard.
- Don't use uppercase eyebrows, middle-dot meta lines, arrows on call-to-action buttons, or mono captions.
- Don't use gradient chips or icon tiles in front of names.
- Don't use violet, cream-and-serif, or a near-black page with an acid accent.
- Don't add a second accent. In B, don't add any accent at all; the backlight white does that job.
- Don't use more than three typefaces, or mono for prose.
