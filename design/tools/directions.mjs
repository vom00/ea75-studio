// Phase 2: writes two static mockups of the Lighting page, one per design direction, from the real key layout.
// They are pictures to choose from, not the app: no device code, nothing sent.
//   node design/tools/directions.mjs   ->  design/directions/a-keycap.html, b-underglow.html
import { mkdirSync, writeFileSync } from 'node:fs';
import { KEYS, BOARD_W, BOARD_H } from '../../app/src/protocol/layout.ts';

const OUT = new URL('../directions/', import.meta.url);
mkdirSync(OUT, { recursive: true });

// ---------- colour helpers ----------
const hsv = (h, s, v) => {
  h = ((h % 360) + 360) % 360;
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)].map((x) => Math.round(x * 255));
};
const hex = (c) => '#' + c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
const parse = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

// The preview frame: a warm-to-sea sweep (red, orange, yellow, green, cyan), no violet.
const LED = new Map(KEYS.map((k) => [k.led, hsv(352 + ((k.x + k.w / 2) / BOARD_W) * 205 + k.y * 6, 0.92, 1)]));

const U = 60, PAD = 26;
const VW = BOARD_W * U + PAD * 2, VH = BOARD_H * U + PAD * 2;
const rect = (k) => ({ x: PAD + k.x * U + 2.5, y: PAD + k.y * U + 2.5, w: k.w * U - 5, h: k.h * U - 5 });

/** Direction A: light grey "pudding" keycaps, colour shows on the translucent skirt and between keys. */
function keyboardA() {
  const glow = KEYS.map((k) => { const r = rect(k); return `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="9" fill="${hex(LED.get(k.led))}"/>`; }).join('');
  const caps = KEYS.map((k) => {
    const r = rect(k), c = LED.get(k.led);
    const skirt = hex(mix(c, [255, 255, 255], 0.18));
    const top = hex(mix([247, 248, 249], c, 0.07));
    const small = k.label.length > 3;
    return `<g class="cap${''}"><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="9" fill="${skirt}"/>` +
      `<rect x="${r.x + 5}" y="${r.y + 3}" width="${r.w - 10}" height="${r.h - 12}" rx="6.5" fill="${top}" class="cap-top"/>` +
      `<text x="${r.x + 11}" y="${r.y + 21}" class="lg${small ? ' sm' : ''}">${esc(k.label)}</text>` +
      (k.sub ? `<text x="${r.x + 11}" y="${r.y + r.h - 16}" class="lg2">${esc(k.sub)}</text>` : '') + '</g>';
  }).join('');
  return `<svg viewBox="0 0 ${VW} ${VH + 40}" class="kb" role="img" aria-label="Keyboard preview">
<defs><filter id="ug" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="22"/></filter>
<filter id="gap" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="7"/></filter></defs>
<g filter="url(#ug)" opacity=".42" transform="translate(0 26)">${glow}</g>
<rect x="6" y="6" width="${VW - 12}" height="${VH - 12}" rx="20" class="case"/>
<rect x="${PAD - 8}" y="${PAD - 8}" width="${VW - PAD * 2 + 16}" height="${VH - PAD * 2 + 16}" rx="12" class="plate"/>
<g filter="url(#gap)" opacity=".7">${glow}</g>${caps}</svg>`;
}

/** Direction B: dark caps lit from below, shine-through legends, light spilling onto the desk. */
function keyboardB() {
  const glow = KEYS.map((k) => { const r = rect(k); return `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="9" fill="${hex(LED.get(k.led))}"/>`; }).join('');
  const caps = KEYS.map((k) => {
    const r = rect(k), c = LED.get(k.led);
    const skirt = hex(mix([40, 43, 49], c, 0.42));
    const top = hex(mix([50, 54, 61], c, 0.2));
    const legend = hex(mix(c, [255, 255, 255], 0.55));
    const small = k.label.length > 3;
    return `<g class="cap${''}"><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="9" fill="${skirt}"/>` +
      `<rect x="${r.x + 5}" y="${r.y + 3}" width="${r.w - 10}" height="${r.h - 12}" rx="6.5" fill="${top}" class="cap-top"/>` +
      `<text x="${r.x + 11}" y="${r.y + 21}" class="lg${small ? ' sm' : ''}" fill="${legend}">${esc(k.label)}</text>` +
      (k.sub ? `<text x="${r.x + 11}" y="${r.y + r.h - 16}" class="lg2" fill="${legend}">${esc(k.sub)}</text>` : '') + '</g>';
  }).join('');
  return `<svg viewBox="0 0 ${VW} ${VH + 50}" class="kb" role="img" aria-label="Keyboard preview">
<defs><filter id="ug" x="-12%" y="-40%" width="124%" height="190%"><feGaussianBlur stdDeviation="30"/></filter>
<filter id="gap" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="6"/></filter>
<linearGradient id="caseg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3d44"/><stop offset="1" stop-color="#25272c"/></linearGradient></defs>
<g filter="url(#ug)" opacity=".55" transform="translate(0 34)">${glow}</g>
<rect x="6" y="6" width="${VW - 12}" height="${VH - 12}" rx="20" fill="url(#caseg)" class="case"/>
<rect x="${PAD - 8}" y="${PAD - 8}" width="${VW - PAD * 2 + 16}" height="${VH - PAD * 2 + 16}" rx="12" class="plate"/>
<g filter="url(#gap)" opacity=".85">${glow}</g>${caps}</svg>`;
}

function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;'); }

const EFFECTS = [
  ['Static'], ['Single On', 1], ['Single Off', 1], ['Glittering'], ['Fluttering'],
  ['Colourful'], ['Breath'], ['Spectrum'], ['Outward'], ['Scrolling'],
  ['Rolling'], ['Rotating'], ['Explode', 1], ['Launch', 1], ['Ripples', 1],
  ['Flowing'], ['Pulsating'], ['Tilt'], ['Shuttle'], ['Off'],
];
const CURRENT = 'Spectrum';
const NAV = [['Lighting', ['Effects', 'Per-key colours', 'Real-time', 'Music']], ['Keyboard', ['Screen', 'Key mapping', 'Macros', 'Settings']], ['Library', ['Profiles']]];
const PALETTES = [['Warm', ['#ff4b2b', '#ff8a1f', '#ffc53d', '#fff1d6']], ['Sea', ['#1aa3ff', '#22d3ee', '#2dd4a8', '#e6f6ff']]];
const RECENT = ['#ff7a1a', '#22d3ee', '#2dd4a8'];
const COLOR = '#ff7a1a';

const nav = (cls) => `<nav class="side" aria-label="Sections">${NAV.map(([g, items]) => `<div class="nav-g"><span class="nav-t">${g}</span>${items.map((n) => `<a class="nav-i${n === 'Effects' ? ' on' : ''}" ${n === 'Effects' ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</div>`).join('')}<a class="nav-i nav-log">Activity log</a></nav>`;

const topbar = () => `<header class="top"><div class="brand"><span class="brand-mark" aria-hidden="true">E</span>EA75 Studio</div>
<div class="conn"><span class="led" aria-hidden="true"></span>EA75 Max on USB<button class="txt">Disconnect</button></div>
<div class="top-tools"><button class="ib" aria-label="Undo">${ico('undo')}</button><button class="ib" aria-label="Redo" disabled>${ico('redo')}</button><span class="sep"></span><button class="ib" aria-label="Import settings">${ico('in')}</button><button class="ib" aria-label="Export settings">${ico('out')}</button></div></header>`;

function ico(n) {
  const p = { undo: 'M7 5 3 9l4 4M3 9h9a5 5 0 0 1 0 10h-2', redo: 'M13 5l4 4-4 4M17 9H8a5 5 0 0 0 0 10h2', in: 'M10 3v10m-4-4 4 4 4-4M4 16h12', out: 'M10 13V3M6 7l4-4 4 4M4 16h12', drop: 'M13 3l4 4-9 9H4v-4zM11 5l4 4' }[n];
  return `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${p}"/></svg>`;
}

const head = () => `<div class="head"><div><h1>Lighting effects</h1><p class="lede">The keyboard runs these itself, so they keep going when this app is closed.</p></div>
<div class="head-act"><span class="state">Not sent</span><button class="btn primary">Send to keyboard</button></div></div>`;

const picker = (dir) => `<section class="sec" aria-labelledby="c-h"><h2 id="c-h">Colour</h2>
<div class="wheel-row"><canvas class="wheel" width="400" height="400" aria-label="Hue and saturation" role="slider" aria-valuenow="26" aria-valuemin="0" aria-valuemax="360" aria-valuetext="hue 26 degrees, saturation 90%" tabindex="0"></canvas>
<div class="shade"><span class="shade-l">Shade</span><div class="shade-rail" role="slider" aria-label="Shade" aria-valuenow="100" aria-valuemin="0" aria-valuemax="100" tabindex="0"><span class="shade-k"></span></div></div></div>
<div class="entry"><span class="sw-big" style="background:${COLOR}"></span>
<label class="f hexf"><span>Hex</span><input class="mono" value="${COLOR}" spellcheck="false"></label>
${['R', 'G', 'B'].map((c, i) => `<label class="f"><span>${c}</span><input class="mono" value="${parse(COLOR)[i]}" inputmode="numeric"></label>`).join('')}</div>
<button class="btn ghost drop">${ico('drop')}Pick from screen</button>
<div class="swrow"><span class="sw-l">Recent</span><div class="sws">${Array.from({ length: 8 }, (_, i) => RECENT[i] ? `<button class="sw" style="--c:${RECENT[i]}" aria-label="${RECENT[i]}"></button>` : '<span class="sw empty" aria-hidden="true"></span>').join('')}</div></div>
${PALETTES.map(([n, cs]) => `<div class="swrow"><span class="sw-l">${n}</span><div class="sws">${cs.map((c) => `<button class="sw${c === '#ff8a1f' ? ' on' : ''}" style="--c:${c}" aria-label="${c}"></button>`).join('')}<button class="sw add" aria-label="Add the current colour to ${n}">+</button></div></div>`).join('')}
<button class="txt">New palette</button></section>`;

// ---------- Direction A: Keycap ----------
const A_CSS = `
:root{--desk:#e3e5e8;--shell:#eceef1;--face:#f7f8f9;--skirt:#c9ced5;--line:#d3d7dc;--ink:#17191c;--ink2:#3f444c;--muted:#5d636d;
--accent:#2447d0;--accent-skirt:#1a349c;--ok:#1d7a4b;--err:#c0262d;
--ui:'Bahnschrift','DIN Alternate','Segoe UI',sans-serif;--mono:'Cascadia Mono','Consolas',monospace;--r:8px;--e:cubic-bezier(.16,1,.3,1)}
*{box-sizing:border-box}html,body{margin:0;height:100%}
body{font:400 14.5px/1.45 var(--ui);color:var(--ink);background:var(--desk);font-variation-settings:'wdth' 100}
body::before{content:'';position:fixed;inset:0;pointer-events:none;opacity:.035;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")}
.app{display:grid;grid-template-columns:208px 1fr;grid-template-rows:56px 1fr;height:100vh}
.top{grid-column:1/-1;display:flex;align-items:center;gap:24px;padding:0 20px;border-bottom:1px solid var(--line);background:var(--shell)}
.brand{display:flex;align-items:center;gap:10px;font-weight:600;font-size:16px;width:168px}
.brand-mark{width:22px;height:21px;border-radius:5px;font:600 10px/1 var(--ui);padding:3px 0 0 4px;background:var(--face);box-shadow:inset 0 -3px 0 var(--skirt),0 0 0 1px var(--line)}
.conn{display:flex;align-items:center;gap:10px;color:var(--ink2)}
.led{width:8px;height:8px;border-radius:50%;background:#27b36a;box-shadow:inset 0 0 0 1px rgb(0 0 0/.15)}
.top-tools{margin-left:auto;display:flex;align-items:center;gap:6px}.sep{width:1px;height:22px;background:var(--line);margin:0 6px}
.ib{width:34px;height:32px;border:0;border-radius:7px;background:var(--face);color:var(--ink2);display:grid;place-items:center;box-shadow:inset 0 -2px 0 var(--skirt),0 0 0 1px var(--line)}
.ib:disabled{color:#a6abb3;box-shadow:0 0 0 1px var(--line)}
.side{padding:20px 12px;display:flex;flex-direction:column;gap:18px;border-right:1px solid var(--line);background:var(--shell)}
.nav-g{display:flex;flex-direction:column;gap:2px}.nav-t{font-size:12.5px;color:var(--muted);padding:0 10px 4px}
.nav-i{padding:7px 10px;border-radius:7px;color:var(--ink2);font-size:14.5px}
.nav-i.on{background:var(--face);color:var(--ink);font-weight:600;box-shadow:inset 0 -2px 0 var(--skirt),0 0 0 1px var(--line)}
.nav-log{margin-top:auto}
main{overflow:auto;padding:26px 30px 40px;display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:22px 32px;align-content:start}
.head{grid-column:1;display:flex;align-items:flex-end;justify-content:space-between;gap:20px}
h1{font-size:30px;font-weight:600;letter-spacing:-.01em;margin:0;font-variation-settings:'wdth' 100}
.lede{margin:6px 0 0;color:var(--ink2);max-width:46ch}
.head-act{display:flex;align-items:center;gap:14px;white-space:nowrap}.state{color:var(--muted)}
.btn{font:inherit;font-weight:600;border:0;border-radius:var(--r);padding:10px 16px 12px;cursor:pointer;transition:transform .12s var(--e),box-shadow .12s var(--e)}
.btn.primary{background:var(--accent);color:#fff;box-shadow:inset 0 -4px 0 var(--accent-skirt)}
.btn.ghost{background:var(--face);color:var(--ink);box-shadow:inset 0 -3px 0 var(--skirt),0 0 0 1px var(--line);display:inline-flex;gap:8px;align-items:center}
.btn:active{transform:translateY(2px) scale(.97)}
.stage{grid-column:1}
.kb{width:100%;height:auto;display:block}
.kb .case{fill:#d2d6dc}.kb .plate{fill:#c4c9d0}
.kb .cap-top{stroke:rgb(0 0 0/.06)}
.kb .lg{font:600 15px var(--ui);fill:#2b2f36}.kb .lg.sm{font-size:12.5px}.kb .lg2{font:500 12.5px var(--ui);fill:#5d636d}
.kb .is-sel .cap-top{stroke:var(--accent);stroke-width:3}
.stage-foot{display:flex;justify-content:space-between;align-items:center;color:var(--muted);margin-top:4px}
.txt{font:inherit;border:0;background:none;color:var(--accent);font-weight:600;padding:4px 2px;cursor:pointer}
.effects{grid-column:1}
h2{font-size:15px;font-weight:600;margin:0 0 12px;color:var(--ink)}
.caps{display:grid;grid-template-columns:repeat(5,1fr);gap:10px}
.ecap{position:relative;height:58px;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start;border-radius:9px;background:var(--face);box-shadow:inset 0 -5px 0 var(--skirt),0 0 0 1px var(--line);padding:9px 12px;font-weight:600;color:var(--ink);text-align:left;border:0;font:inherit;font-weight:600}
.ecap small{font-weight:400;font-size:12px;color:var(--muted)}
.ecap.on{background:var(--accent);color:#fff;box-shadow:inset 0 -2px 0 var(--accent-skirt);transform:translateY(3px)}
.ecap.on small{color:#dfe5ff}
.rail{grid-column:2;grid-row:1/span 4;display:flex;flex-direction:column;gap:26px;padding:22px 22px 26px;background:var(--shell);border-radius:14px;box-shadow:0 0 0 1px var(--line)}
.sec{display:flex;flex-direction:column;gap:12px}.sec+.sec{border-top:1px solid var(--line);padding-top:22px}
.ctl{display:flex;flex-direction:column;gap:8px}.ctl-h{display:flex;justify-content:space-between;color:var(--ink2)}
.ctl-h .mono{color:var(--ink);font-family:var(--mono)}
.steps{display:grid;grid-template-columns:repeat(6,1fr);gap:6px}
.step{height:34px;border-radius:7px;border:0;background:var(--face);box-shadow:inset 0 -3px 0 var(--skirt),0 0 0 1px var(--line);font:600 13.5px var(--mono);color:var(--ink2)}
.step.on{background:var(--accent);color:#fff;box-shadow:inset 0 -1px 0 var(--accent-skirt);transform:translateY(2px)}
.dir{display:grid;grid-template-columns:repeat(3,40px);grid-template-rows:34px 34px;gap:5px}
.dir .step{font-family:var(--ui)}.dir .up{grid-column:2}.dir .l{grid-column:1;grid-row:2}.dir .d{grid-column:2;grid-row:2}.dir .r{grid-column:3;grid-row:2}
.toggles{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.lock{position:relative;text-align:left;height:58px;border-radius:9px;border:0;background:var(--face);box-shadow:inset 0 -4px 0 var(--skirt),0 0 0 1px var(--line);padding:9px 12px;font:600 14px var(--ui);color:var(--ink)}
.lock small{display:block;font-weight:400;font-size:12px;color:var(--muted)}
.lock::after{content:'';position:absolute;right:12px;top:12px;width:8px;height:8px;border-radius:50%;background:#b9bec6}
.lock.on::after{background:#27b36a;box-shadow:0 0 0 3px rgb(39 179 106/.18)}
.wheel-row{display:flex;gap:16px;align-items:stretch}.wheel{width:200px;height:200px}
.shade{display:flex;flex-direction:column;align-items:center;gap:6px}.shade-l{font-size:12.5px;color:var(--muted)}
.shade-rail{position:relative;flex:1;width:16px;border-radius:8px;background:linear-gradient(${COLOR},#000);box-shadow:0 0 0 1px var(--line)}
.shade-k{position:absolute;left:-3px;right:-3px;top:8%;height:10px;border-radius:4px;background:var(--face);box-shadow:0 1px 3px rgb(0 0 0/.35)}
.entry{display:grid;grid-template-columns:40px 1.6fr 1fr 1fr 1fr;gap:8px;align-items:end}
.sw-big{height:40px;border-radius:8px;box-shadow:inset 0 0 0 1px rgb(0 0 0/.12)}
.f{display:flex;flex-direction:column;gap:4px;font-size:12.5px;color:var(--muted)}
.f input{width:100%;height:36px;border-radius:7px;border:1px solid var(--line);background:#fff;padding:0 8px;font:500 13.5px var(--mono);color:var(--ink)}
.drop{align-self:flex-start;padding:8px 12px 10px}
.swrow{display:grid;grid-template-columns:56px 1fr;align-items:center;gap:8px}.sw-l{color:var(--ink2);font-size:13.5px}
.sws{display:flex;gap:7px;flex-wrap:wrap}
.sw{width:26px;height:26px;border-radius:7px;border:0;background:var(--c);box-shadow:inset 0 -3px 0 rgb(0 0 0/.22),0 0 0 1px rgb(0 0 0/.08);padding:0}
.sw.on{outline:2px solid var(--ink);outline-offset:2px}
.sw.empty{background:transparent;box-shadow:inset 0 0 0 1px var(--line)}
.sw.add{background:var(--face);box-shadow:inset 0 -3px 0 var(--skirt),0 0 0 1px var(--line);font:600 15px var(--ui);color:var(--ink2)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media (max-width:1200px){.app{grid-template-columns:172px 1fr}main{grid-template-columns:minmax(0,1fr) 290px;padding:22px;gap:18px 22px}.head,.stage{grid-column:1/-1}.rail{grid-row:3/span 2}.caps{grid-template-columns:repeat(3,1fr)}}
`;

// ---------- Direction B: Underglow ----------
const B_CSS = `
:root{--desk:#1e2025;--slab:#26292f;--raise:#30333a;--line:#383c44;--text:#eeeff1;--text2:#b9bdc5;--muted:#9096a0;
--key:#e8e9ec;--key-skirt:#b5b8bf;--white:#f4f2ee;--ok:#4fd18b;--err:#ff6b6b;
--ui:'Segoe UI Variable Text','Segoe UI',sans-serif;--disp:'Bahnschrift','Segoe UI',sans-serif;--mono:'Cascadia Mono','Consolas',monospace;--r:9px;--e:cubic-bezier(.16,1,.3,1)}
*{box-sizing:border-box}html,body{margin:0;height:100%}
body{font:400 14px/1.45 var(--ui);color:var(--text);background:var(--desk)}
body::before{content:'';position:fixed;inset:0;pointer-events:none;opacity:.045;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")}
.app{display:grid;grid-template-columns:208px 1fr;grid-template-rows:56px 1fr;height:100vh}
.top{grid-column:1/-1;display:flex;align-items:center;gap:24px;padding:0 20px;border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:10px;font:600 16px var(--disp);width:168px}
.brand-mark{width:22px;height:21px;border-radius:5px;font:600 10px/1 var(--ui);padding:3px 0 0 4px;background:var(--raise);box-shadow:inset 0 -3px 0 #1a1c20,0 0 0 1px var(--line)}
.conn{display:flex;align-items:center;gap:10px;color:var(--text2)}
.led{width:8px;height:8px;border-radius:50%;background:var(--ok)}
.top-tools{margin-left:auto;display:flex;align-items:center;gap:4px}.sep{width:1px;height:22px;background:var(--line);margin:0 8px}
.ib{width:34px;height:32px;border:0;border-radius:8px;background:none;color:var(--text2);display:grid;place-items:center}
.ib:disabled{color:#5b606a}
.side{padding:20px 12px;display:flex;flex-direction:column;gap:18px;border-right:1px solid var(--line)}
.nav-g{display:flex;flex-direction:column;gap:2px}.nav-t{font-size:12.5px;color:var(--muted);padding:0 10px 4px}
.nav-i{padding:7px 10px;border-radius:8px;color:var(--text2)}
.nav-i.on{background:var(--raise);color:var(--text);font-weight:600}
.nav-log{margin-top:auto}
main{overflow:auto;padding:26px 30px 40px;display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:20px 32px;align-content:start}
.head{grid-column:1;display:flex;align-items:flex-end;justify-content:space-between;gap:20px}
h1{font:600 31px/1.1 var(--disp);letter-spacing:-.005em;margin:0;font-variation-settings:'wdth' 88}
.lede{margin:7px 0 0;color:var(--text2);max-width:46ch}
.head-act{display:flex;align-items:center;gap:14px;white-space:nowrap}.state{color:var(--muted)}
.btn{font:inherit;font-weight:600;border:0;border-radius:var(--r);padding:10px 16px 11px;cursor:pointer;transition:transform .12s var(--e)}
.btn.primary{background:var(--key);color:#16181b;box-shadow:inset 0 -3px 0 var(--key-skirt)}
.btn.ghost{background:var(--raise);color:var(--text);display:inline-flex;gap:8px;align-items:center;box-shadow:inset 0 -2px 0 #1b1d21}
.btn:active{transform:translateY(1px) scale(.97)}
.stage{grid-column:1;position:relative}
.kb{width:100%;height:auto;display:block}
.kb .plate{fill:#17181c}.kb .cap-top{stroke:rgb(255 255 255/.05)}
.kb .lg{font:600 15px var(--disp)}.kb .lg.sm{font-size:12.5px}.kb .lg2{font:500 12.5px var(--disp);opacity:.8}
.kb .is-sel .cap-top{stroke:var(--white);stroke-width:3}
.stage-foot{display:flex;justify-content:space-between;align-items:center;color:var(--muted);margin-top:-6px}
.txt{font:inherit;border:0;background:none;color:var(--text);font-weight:600;padding:4px 2px;text-decoration:underline;text-decoration-color:#5b606a;text-underline-offset:3px;cursor:pointer}
.effects{grid-column:1}
h2{font:600 15px var(--disp);margin:0 0 12px;color:var(--text);font-variation-settings:'wdth' 88}
.lcd{display:grid;grid-template-columns:repeat(3,1fr);grid-auto-flow:column;grid-template-rows:repeat(7,auto);gap:2px 18px;padding:12px;border-radius:12px;background:#121316;box-shadow:inset 0 0 0 1px #2b2e34,inset 0 2px 12px rgb(0 0 0/.5)}
.row{display:flex;justify-content:space-between;align-items:baseline;padding:7px 10px;border-radius:6px;color:var(--text2);border:0;background:none;font:inherit;text-align:left}
.row small{color:var(--muted);font-size:12px}
.row.on{background:var(--white);color:#141518;font-weight:600}.row.on small{color:#4a4e56}
.rail{grid-column:2;grid-row:1/span 4;display:flex;flex-direction:column;gap:24px;padding:22px 22px 26px;background:var(--slab);border-radius:16px;box-shadow:inset 0 1px 0 rgb(255 255 255/.04)}
.sec{display:flex;flex-direction:column;gap:12px}.sec+.sec{border-top:1px solid var(--line);padding-top:22px}
.knobs{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.knob{display:flex;flex-direction:column;align-items:center;gap:6px;color:var(--text2)}
.knob svg{width:112px;height:112px}
.knob .v{font:600 22px var(--mono);fill:var(--text)}
.dirpad{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.seg{height:34px;border-radius:8px;border:0;background:var(--raise);color:var(--text2);font:600 14px var(--disp)}
.seg.on{background:var(--key);color:#16181b;box-shadow:inset 0 -2px 0 var(--key-skirt)}
.sw-line{display:flex;justify-content:space-between;align-items:center;gap:14px}
.sw-line small{display:block;color:var(--muted);font-size:12.5px}
.switch{width:42px;height:24px;border-radius:12px;background:#3d4149;position:relative;flex:none}
.switch::after{content:'';position:absolute;left:3px;top:3px;width:18px;height:18px;border-radius:50%;background:#8d929b}
.switch.on{background:var(--key)}.switch.on::after{left:21px;background:#1c1e22}
.ctl-l{color:var(--text2)}
.wheel-row{display:flex;gap:16px;align-items:stretch}.wheel{width:200px;height:200px}
.shade{display:flex;flex-direction:column;align-items:center;gap:6px}.shade-l{font-size:12.5px;color:var(--muted)}
.shade-rail{position:relative;flex:1;width:16px;border-radius:8px;background:linear-gradient(${COLOR},#000);box-shadow:0 0 0 1px var(--line)}
.shade-k{position:absolute;left:-3px;right:-3px;top:8%;height:10px;border-radius:4px;background:var(--white);box-shadow:0 1px 3px rgb(0 0 0/.5)}
.entry{display:grid;grid-template-columns:40px 1.6fr 1fr 1fr 1fr;gap:8px;align-items:end}
.sw-big{height:40px;border-radius:50%;width:40px;box-shadow:0 0 0 1px rgb(255 255 255/.15)}
.f{display:flex;flex-direction:column;gap:4px;font-size:12.5px;color:var(--muted)}
.f input{width:100%;height:36px;border-radius:8px;border:1px solid var(--line);background:#1b1d21;padding:0 8px;font:500 13.5px var(--mono);color:var(--text)}
.drop{align-self:flex-start;padding:8px 12px 9px}
.swrow{display:grid;grid-template-columns:56px 1fr;align-items:center;gap:8px}.sw-l{color:var(--text2);font-size:13.5px}
.sws{display:flex;gap:8px;flex-wrap:wrap}
.sw{width:24px;height:24px;border-radius:50%;border:0;background:var(--c);padding:0;box-shadow:0 0 0 1px rgb(255 255 255/.12)}
.sw.on{outline:2px solid var(--white);outline-offset:3px}
.sw.empty{background:transparent;box-shadow:inset 0 0 0 1px var(--line)}
.sw.add{background:var(--raise);color:var(--text2);font:600 15px var(--ui);line-height:24px}
:focus-visible{outline:2px solid var(--white);outline-offset:2px}
@media (max-width:1200px){.app{grid-template-columns:172px 1fr}main{grid-template-columns:minmax(0,1fr) 290px;padding:22px;gap:18px 22px}.head,.stage{grid-column:1/-1}.rail{grid-row:3/span 2}.lcd{grid-template-columns:1fr 1fr;grid-template-rows:repeat(10,auto)}.knob svg{width:96px;height:96px}}
`;

function knob(label, value, max = 5) {
  // 270° dial with max+1 detents; the lit arc is backlight white.
  const cx = 56, cy = 56, R = 40, a0 = 135, span = 270;
  const pt = (a, r) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)];
  const arc = (from, to) => { const [x0, y0] = pt(from, R), [x1, y1] = pt(to, R); return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };
  const ticks = Array.from({ length: max + 1 }, (_, i) => { const a = a0 + (span * i) / max; const [x0, y0] = pt(a, R + 7), [x1, y1] = pt(a, R + 11); return `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="${i <= value ? '#f4f2ee' : '#5b606a'}" stroke-width="2" stroke-linecap="round"/>`; }).join('');
  const av = a0 + (span * value) / max;
  const [px, py] = pt(av, R - 14);
  return `<div class="knob"><svg viewBox="0 0 112 112" role="slider" aria-label="${label}" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${value}" tabindex="0">
<path d="${arc(a0, a0 + span)}" stroke="#3a3e46" stroke-width="6" fill="none" stroke-linecap="round"/>
<path d="${arc(a0, av)}" stroke="#f4f2ee" stroke-width="6" fill="none" stroke-linecap="round"/>${ticks}
<circle cx="${cx}" cy="${cy}" r="27" fill="#30333a" stroke="#1a1c20" stroke-width="2"/><circle cx="${px}" cy="${py}" r="3" fill="#f4f2ee"/>
<text x="${cx}" y="${cy + 8}" text-anchor="middle" class="v">${value}</text></svg><span>${label}</span></div>`;
}

const pageA = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Direction A: Keycap</title><style>${A_CSS}</style></head><body>
<div class="app">${topbar()}${nav()}<main>
${head()}
<section class="stage" aria-label="Preview">${keyboardA()}<div class="stage-foot"><span>Preview of the effect, approximate.</span><button class="txt">Pause preview</button></div></section>
<section class="effects" aria-labelledby="e-h"><h2 id="e-h">Effect</h2><div class="caps" role="radiogroup" aria-labelledby="e-h">
${EFFECTS.map(([n, r]) => `<button class="ecap${n === CURRENT ? ' on' : ''}" role="radio" aria-checked="${n === CURRENT}">${n}${r ? '<small>reacts to keys</small>' : ''}</button>`).join('')}</div></section>
<aside class="rail">
<section class="sec" aria-labelledby="k-h"><h2 id="k-h">Controls</h2>
<div class="ctl"><div class="ctl-h"><span>Brightness</span><span class="mono">4</span></div><div class="steps">${[0, 1, 2, 3, 4, 5].map((i) => `<button class="step${i === 4 ? ' on' : ''}">${i}</button>`).join('')}</div></div>
<div class="ctl"><div class="ctl-h"><span>Speed</span><span class="mono">3</span></div><div class="steps">${[0, 1, 2, 3, 4, 5].map((i) => `<button class="step${i === 3 ? ' on' : ''}">${i}</button>`).join('')}</div></div>
<div class="ctl"><div class="ctl-h"><span>Direction</span><span>Right</span></div><div class="dir"><button class="step up" aria-label="Up">↑</button><button class="step l" aria-label="Left">←</button><button class="step d" aria-label="Down">↓</button><button class="step r on" aria-label="Right">→</button></div></div>
<div class="toggles"><button class="lock on" aria-pressed="true">Rainbow<small>Cycle every key</small></button><button class="lock on" aria-pressed="true">Live apply<small>Send as you edit</small></button></div>
</section>
${picker('a')}
</aside></main></div>${wheelScript('#f7f8f9')}</body></html>`;

const pageB = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Direction B: Underglow</title><style>${B_CSS}</style></head><body>
<div class="app">${topbar()}${nav()}<main>
${head()}
<section class="stage" aria-label="Preview">${keyboardB()}<div class="stage-foot"><span>Preview of the effect, approximate.</span><button class="txt">Pause preview</button></div></section>
<section class="effects" aria-labelledby="e-h"><h2 id="e-h">Effect</h2><div class="lcd" role="radiogroup" aria-labelledby="e-h">
${EFFECTS.map(([n, r]) => `<button class="row${n === CURRENT ? ' on' : ''}" role="radio" aria-checked="${n === CURRENT}">${n}${r ? '<small>reacts to keys</small>' : ''}</button>`).join('')}</div></section>
<aside class="rail">
<section class="sec" aria-labelledby="k-h"><h2 id="k-h">Controls</h2>
<div class="knobs">${knob('Brightness', 4)}${knob('Speed', 3)}</div>
<div class="ctl-l">Direction</div><div class="dirpad"><button class="seg" aria-label="Up">↑</button><button class="seg" aria-label="Down">↓</button><button class="seg" aria-label="Left">←</button><button class="seg on" aria-label="Right">→</button></div>
<div class="sw-line"><div>Rainbow<small>Every key cycles through colours.</small></div><span class="switch on" role="switch" aria-checked="true" aria-label="Rainbow"></span></div>
<div class="sw-line"><div>Live apply<small>Send each change as you make it.</small></div><span class="switch on" role="switch" aria-checked="true" aria-label="Live apply"></span></div>
</section>
${picker('b')}
</aside></main></div>${wheelScript('#30333a')}</body></html>`;

function wheelScript(markerRing) {
  return `<script>
const c=document.querySelector('.wheel'),g=c.getContext('2d'),n=c.width,r0=n/2,img=g.createImageData(n,n);
const hsv=(h,s,v)=>{const f=k=>{k=(k+h/60)%6;return v-v*s*Math.max(0,Math.min(k,4-k,1))};return[f(5),f(3),f(1)].map(x=>x*255)};
for(let y=0;y<n;y++)for(let x=0;x<n;x++){const dx=x-r0+.5,dy=y-r0+.5,d=Math.hypot(dx,dy);if(d>r0)continue;const i=(y*n+x)*4;const[r,gg,b]=hsv((Math.atan2(dy,dx)*180/Math.PI+360)%360,Math.min(1,d/r0),1);img.data[i]=r;img.data[i+1]=gg;img.data[i+2]=b;img.data[i+3]=d>r0-1.5?Math.round((r0-d)/1.5*255):255}
g.putImageData(img,0,0);const a=(26)*Math.PI/180,s=.9;g.lineWidth=5;g.strokeStyle='${markerRing}';g.beginPath();g.arc(r0+Math.cos(a)*s*r0,r0+Math.sin(a)*s*r0,13,0,7);g.stroke();g.lineWidth=2;g.strokeStyle='rgba(0,0,0,.45)';g.beginPath();g.arc(r0+Math.cos(a)*s*r0,r0+Math.sin(a)*s*r0,16,0,7);g.stroke();
</script>`;
}

writeFileSync(new URL('a-keycap.html', OUT), pageA());
writeFileSync(new URL('b-underglow.html', OUT), pageB());
console.log('wrote', new URL('a-keycap.html', OUT).pathname, new URL('b-underglow.html', OUT).pathname);
