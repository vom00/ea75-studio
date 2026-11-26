// The keyboard in 3D (Phase 5a). It is loaded only when the 3D view is switched on, so three.js stays out of the
// main bundle. It is built from the measured layout with no maker meshes or images: one rounded body and top per key
// size (instanced, so a few draw calls), a case with the plate set into it, every legend on one transparent sheet,
// and the same light between the keys and on the desk as the flat drawing, from the same color maths.
// It draws only when something changes (colors, the view, its size), never while off screen or in a hidden tab.
// It is a preview: painting, selecting and key-by-key keyboard use stay on the flat drawing. Here a click on a key
// counts as a tap (for effects that react to keys), a drag or the arrow keys tilt the view, Home turns it back.
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import {
  AmbientLight, CanvasTexture, Color, DirectionalLight, ExtrudeGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, NearestFilter, PerspectiveCamera, PlaneGeometry, Raycaster, SRGBColorSpace, Scene, Shape, Vector2,
  Vector3, WebGLRenderer,
} from 'three';
import type { BufferGeometry, Material, Texture } from 'three';
import { BOARD_H, BOARD_W, KEYS } from '../protocol/layout.ts';
import type { KeyDef } from '../protocol/layout.ts';
import type { RGB } from '../protocol/packets.ts';
import { GAP, U, lit, lookRgb } from './keyboardArt.ts';

// ------------------------------------------------------------------ measurements, in key units (1u = 19.05 mm)
const G = GAP / U; // gap between caps, as drawn flat
const CASE_M = 20 / U; // case edge beyond the keys
const PLATE_M = 8 / U; // plate edge beyond the keys
const CASE_W = BOARD_W + CASE_M * 2, CASE_D = BOARD_H + CASE_M * 2;
const PLATE_W = BOARD_W + PLATE_M * 2, PLATE_D = BOARD_H + PLATE_M * 2;
const CASE_H = 0.56; // top of the case
const PLATE_Y = 0.3; // the plate, set into the case
const SKIRT_H = 0.38; // cap body
const FACE_H = 0.06; // cap top, sitting on the body
const FACE_Y = PLATE_Y + SKIRT_H - 0.01;
const FACE_TOP = FACE_Y + FACE_H;
const kx = (k: KeyDef) => k.x + k.w / 2 - BOARD_W / 2;
const kz = (k: KeyDef) => k.y + k.h / 2 - BOARD_H / 2;

// ------------------------------------------------------------------ the view: turn and tilt, in degrees
const HOME = { yaw: 0, pitch: 38 };
const YAW = 25, PITCH_MIN = 15, PITCH_MAX = 60;
const TARGET = new Vector3(0, 0.25, 0.1);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The house ease, cubic-bezier(.16, 1, .3, 1). */
function ease(x: number) {
  const x1 = 0.16, y1 = 1, x2 = 0.3, y2 = 1;
  let t = x;
  for (let i = 0; i < 8; i++) {
    const f = 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3 - x;
    const d = 3 * x1 * (1 - t) ** 2 + 6 * (x2 - x1) * t * (1 - t) + 3 * (1 - x2) * t * t;
    if (Math.abs(d) < 1e-6) break;
    t = clamp(t - f / d, 0, 1);
  }
  return 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
}

function rrect(w: number, d: number, r: number) {
  const s = new Shape();
  const x = -w / 2, y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r); s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d); s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
/** A rounded slab lying flat, h tall with its bottom at y = 0 (the bevel grows the shape by `bevel` all round). */
function slab(shape: Shape, h: number, bevel: number) {
  const g = new ExtrudeGeometry(shape, {
    depth: Math.max(0.001, h - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 5,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, bevel, 0);
  return g;
}
function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.round(w); c.height = Math.round(h);
  return c;
}

// ------------------------------------------------------------------ the flat sheets: legends, ink, glows
const LEG = 112; // px per unit on the legend sheet
const FAMILY = '"Bahnschrift SemiCondensed", Bahnschrift, "Segoe UI Variable Text", "Segoe UI", sans-serif';
/** White legends on black, used as the legend sheet's alpha: the same places and sizes as the flat drawing. */
function drawLegends(c: HTMLCanvasElement) {
  const g = c.getContext('2d')!;
  const s = c.width / BOARD_W;
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  for (const k of KEYS) {
    const x = (k.x + 13.5 / U) * s;
    g.fillStyle = '#fff';
    g.font = `600 ${((k.label.length > 3 ? 12.5 : 15) / U) * s}px ${FAMILY}`;
    g.fillText(k.label, x, (k.y + 23.5 / U) * s);
    if (k.sub) {
      g.fillStyle = '#ccc';
      g.font = `500 ${(12.5 / U) * s}px ${FAMILY}`;
      g.fillText(k.sub, x, (k.y + k.h - 18.5 / U) * s);
    }
  }
}
/** Each key's legend color over its whole cell, so the legend sheet takes its color from here. */
function drawInk(c: HTMLCanvasElement, colorOf: (led: number) => RGB | undefined) {
  const g = c.getContext('2d')!;
  const s = c.width / BOARD_W;
  for (const k of KEYS) {
    const ink = lookRgb(colorOf(k.led)).ink;
    g.fillStyle = `rgb(${ink[0]} ${ink[1]} ${ink[2]})`;
    g.fillRect(k.x * s, k.y * s, k.w * s, k.h * s);
  }
}
interface Area { x0: number; z0: number; w: number; d: number }
const GAP_AREA: Area = { x0: -PLATE_W / 2, z0: -PLATE_D / 2, w: PLATE_W, d: PLATE_D };
const DESK_AREA: Area = { x0: -(CASE_W + 6) / 2, z0: -(CASE_D + 5) / 2 + 0.6, w: CASE_W + 6, d: CASE_D + 5 };
/** The lit keys as colored blocks, blurred: light between the keys, or light on the desk (shifted to the front). */
function drawGlow(src: HTMLCanvasElement, out: HTMLCanvasElement, a: Area, colorOf: (led: number) => RGB | undefined, blurUnits: number, shift: number) {
  const s = src.width / a.w;
  const g = src.getContext('2d')!;
  g.clearRect(0, 0, src.width, src.height);
  for (const k of KEYS) {
    const c = colorOf(k.led);
    if (!lit(c)) continue;
    g.fillStyle = `rgb(${c.r} ${c.g} ${c.b})`;
    g.fillRect((k.x - BOARD_W / 2 + G / 2 - a.x0) * s, (k.y - BOARD_H / 2 + G / 2 + shift - a.z0) * s, (k.w - G) * s, (k.h - G) * s);
  }
  const o = out.getContext('2d')!;
  o.clearRect(0, 0, out.width, out.height);
  o.filter = `blur(${blurUnits * s}px)`;
  o.drawImage(src, 0, 0);
  o.filter = 'none';
}

// ------------------------------------------------------------------ the scene
type ColorOf = (led: number) => RGB | undefined;
interface Source { colors?: ReadonlyMap<number, RGB>; animate?: (tMs: number) => Map<number, RGB> | null; paused: boolean }
interface Engine {
  source(s: Source): void;
  view(): { yaw: number; pitch: number };
  setView(yaw: number, pitch: number): void;
  home(eased: boolean): void;
  pick(clientX: number, clientY: number): number | null;
  dispose(): void;
}

function createEngine(host: HTMLDivElement, hooks: { tilted(v: boolean): void; firstFrame(): void; lost(): void }): Engine {
  // A fresh canvas per engine: a canvas whose context was let go cannot be used again.
  const el = document.createElement('canvas');
  el.className = 'kb3d-canvas';
  el.setAttribute('aria-hidden', 'true');
  host.prepend(el);
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas: el, antialias: true, alpha: true });
  } catch (err) {
    el.remove();
    throw err;
  }
  renderer.setClearColor(0x000000, 0);
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const textures: Texture[] = [];
  const keep = <T extends BufferGeometry | Material | Texture>(list: T[], x: T) => { list.push(x); return x; };

  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 2, 0.5, 200);
  // Matte caps: the tops show their color as drawn flat, fronts a little darker, sides darker still.
  scene.add(new AmbientLight(0xffffff, 1.4));
  const sun = new DirectionalLight(0xffffff, 2.1);
  sun.position.set(-3, 10, 6);
  scene.add(sun);

  // Case: a rim with the plate opening, and a base whose top is the plate.
  const caseMat = keep(materials, new MeshLambertMaterial({ color: '#3a3d44' }));
  const plateMat = keep(materials, new MeshLambertMaterial({ color: '#17181c' }));
  const rimShape = rrect(CASE_W - 0.08, CASE_D - 0.08, 0.3);
  rimShape.holes.push(rrect(PLATE_W + 0.08, PLATE_D + 0.08, 0.24));
  scene.add(new Mesh(keep(geometries, slab(rimShape, CASE_H, 0.04)), caseMat));
  scene.add(new Mesh(keep(geometries, slab(rrect(CASE_W - 0.2, CASE_D - 0.2, 0.25), PLATE_Y, 0)), plateMat));

  // Caps: per key size, a body and a top, each one instanced mesh.
  const capMat = keep(materials, new MeshLambertMaterial({ color: '#ffffff' }));
  const sizes = new Map<string, KeyDef[]>();
  for (const k of KEYS) sizes.set(`${k.w}x${k.h}`, [...(sizes.get(`${k.w}x${k.h}`) ?? []), k]);
  const slots = new Map<number, { body: [InstancedMesh, number]; top: [InstancedMesh, number] }>();
  const caps: InstancedMesh[] = [];
  const ledsOf = new Map<object, number[]>();
  const m = new Matrix4();
  for (const ks of sizes.values()) {
    const w = ks[0].w - G, d = ks[0].h - G;
    const body = new InstancedMesh(keep(geometries, slab(rrect(w - 0.07, d - 0.07, 0.11), SKIRT_H, 0.035)), capMat, ks.length);
    // The top is set in 5 px at the sides, 3 px at the back and 9 px at the front, as drawn flat.
    const top = new InstancedMesh(keep(geometries, slab(rrect(w - 10 / U - 0.04, d - 12 / U - 0.04, 0.09), FACE_H, 0.02)), capMat, ks.length);
    ks.forEach((k, i) => {
      body.setMatrixAt(i, m.makeTranslation(kx(k), PLATE_Y, kz(k)));
      top.setMatrixAt(i, m.makeTranslation(kx(k), FACE_Y, kz(k) - 3 / U));
      slots.set(k.led, { body: [body, i], top: [top, i] });
    });
    for (const mesh of [body, top]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      ledsOf.set(mesh, ks.map((k) => k.led));
      caps.push(mesh);
      scene.add(mesh);
    }
  }

  // Flat sheets: light on the desk, light between the keys, the legends.
  const sheet = (w: number, d: number, y: number, z: number, mat: Material, order: number) => {
    const g = keep(geometries, new PlaneGeometry(w, d));
    g.rotateX(-Math.PI / 2);
    const mesh = new Mesh(g, mat);
    mesh.position.set(0, y, z);
    mesh.renderOrder = order;
    scene.add(mesh);
  };
  const colorTex = (c: HTMLCanvasElement) => { const t = keep(textures, new CanvasTexture(c)); t.colorSpace = SRGBColorSpace; return t; };
  const deskSrc = canvas(DESK_AREA.w * 6, DESK_AREA.d * 6), deskOut = canvas(DESK_AREA.w * 6, DESK_AREA.d * 6);
  const deskTex = colorTex(deskOut);
  sheet(DESK_AREA.w, DESK_AREA.d, 0.004, DESK_AREA.z0 + DESK_AREA.d / 2,
    keep(materials, new MeshBasicMaterial({ map: deskTex, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false })), 1);
  const gapSrc = canvas(PLATE_W * 14, PLATE_D * 14), gapOut = canvas(PLATE_W * 14, PLATE_D * 14);
  const gapTex = colorTex(gapOut);
  sheet(PLATE_W, PLATE_D, PLATE_Y + 0.004, 0,
    keep(materials, new MeshBasicMaterial({ map: gapTex, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false })), 2);
  const legendCanvas = canvas(BOARD_W * LEG, BOARD_H * LEG);
  drawLegends(legendCanvas);
  const legendTex = keep(textures, new CanvasTexture(legendCanvas));
  legendTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const inkCanvas = canvas(BOARD_W * 16, BOARD_H * 16);
  const inkTex = colorTex(inkCanvas);
  inkTex.magFilter = NearestFilter;
  inkTex.minFilter = NearestFilter;
  inkTex.generateMipmaps = false;
  sheet(BOARD_W, BOARD_H, FACE_TOP + 0.004, 0,
    keep(materials, new MeshBasicMaterial({ map: inkTex, alphaMap: legendTex, transparent: true, depthWrite: false, toneMapped: false })), 3);

  const col = new Color();
  const paint = (colorOf: ColorOf) => {
    for (const k of KEYS) {
      const s = slots.get(k.led)!;
      const l = lookRgb(colorOf(k.led));
      s.body[0].setColorAt(s.body[1], col.setRGB(l.skirt[0] / 255, l.skirt[1] / 255, l.skirt[2] / 255, SRGBColorSpace));
      s.top[0].setColorAt(s.top[1], col.setRGB(l.face[0] / 255, l.face[1] / 255, l.face[2] / 255, SRGBColorSpace));
    }
    for (const mesh of caps) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    drawInk(inkCanvas, colorOf);
    drawGlow(gapSrc, gapOut, GAP_AREA, colorOf, 0.1, 0);
    drawGlow(deskSrc, deskOut, DESK_AREA, colorOf, 0.8, 0.57);
    inkTex.needsUpdate = gapTex.needsUpdate = deskTex.needsUpdate = true;
  };

  // Camera: placed by turn and tilt, at the distance that keeps the whole case in frame from that angle.
  let yaw = HOME.yaw, pitch = HOME.pitch, dist = 30;
  const place = () => {
    const y = (yaw * Math.PI) / 180, p = (pitch * Math.PI) / 180;
    camera.position.set(TARGET.x + dist * Math.cos(p) * Math.sin(y), TARGET.y + dist * Math.sin(p), TARGET.z + dist * Math.cos(p) * Math.cos(y));
    camera.lookAt(TARGET);
    camera.updateMatrixWorld();
  };
  const corners: Vector3[] = [];
  for (const x of [-CASE_W / 2, CASE_W / 2]) for (const y of [0, FACE_TOP]) for (const z of [-CASE_D / 2, CASE_D / 2]) corners.push(new Vector3(x, y, z));
  const probe = new Vector3();
  const fit = () => {
    const fits = (d: number) => {
      dist = d; place();
      return corners.every((c) => { probe.copy(c).project(camera); return Math.abs(probe.x) <= 0.96 && Math.abs(probe.y) <= 0.9; });
    };
    let lo = 4, hi = 160;
    for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    dist = hi; place();
  };

  // Drawing: one frame when something changed, a loop only while an effect plays or the view eases home.
  let src: Source = { paused: false };
  let needColors = true, raf = 0, visible = true, first = true, disposed = false, lastT = 0;
  let easeHome: { yaw: number; pitch: number; t0: number } | null = null;
  const frame = (t: number) => {
    raf = 0;
    if (disposed || !visible) return;
    let more = false;
    if (src.animate) {
      if (!src.paused || needColors) {
        const at = src.paused ? lastT || t : t;
        const f = src.animate(at);
        if (f) paint((led) => f.get(led));
        lastT = at;
      }
      more = !src.paused;
    } else if (needColors) {
      const c = src.colors;
      paint((led) => c?.get(led));
    }
    needColors = false;
    if (easeHome) {
      if (easeHome.t0 < 0) easeHome.t0 = t;
      const k = Math.min(1, (t - easeHome.t0) / 240), e = ease(k);
      yaw = easeHome.yaw + (HOME.yaw - easeHome.yaw) * e;
      pitch = easeHome.pitch + (HOME.pitch - easeHome.pitch) * e;
      fit();
      if (k < 1) more = true; else easeHome = null;
    }
    renderer.render(scene, camera);
    if (first) { first = false; hooks.firstFrame(); }
    if (more) raf = requestAnimationFrame(frame);
  };
  const request = () => { if (!raf && !disposed && visible) raf = requestAnimationFrame(frame); };

  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    fit();
    request();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) request(); });
  io.observe(host);
  const onLost = (e: Event) => { e.preventDefault(); hooks.lost(); };
  el.addEventListener('webglcontextlost', onLost);
  resize();

  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const setView = (y: number, p: number) => {
    easeHome = null;
    yaw = clamp(y, -YAW, YAW);
    pitch = clamp(p, PITCH_MIN, PITCH_MAX);
    fit();
    request();
    hooks.tilted(Math.abs(yaw - HOME.yaw) > 0.01 || Math.abs(pitch - HOME.pitch) > 0.01);
  };

  return {
    source(s) { src = s; needColors = true; request(); },
    view: () => ({ yaw, pitch }),
    setView,
    home(eased) {
      if (eased) { easeHome = { yaw, pitch, t0: -1 }; request(); }
      else { yaw = HOME.yaw; pitch = HOME.pitch; fit(); request(); }
      hooks.tilted(false);
    },
    pick(x, y) {
      const r = el.getBoundingClientRect();
      ndc.set(((x - r.left) / r.width) * 2 - 1, -(((y - r.top) / r.height) * 2 - 1));
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.intersectObjects(caps, false).find((h) => h.instanceId !== undefined);
      return hit ? ledsOf.get(hit.object)?.[hit.instanceId!] ?? null : null;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      el.removeEventListener('webglcontextlost', onLost);
      caps.forEach((c) => c.dispose());
      geometries.forEach((g) => g.dispose());
      materials.forEach((x) => x.dispose());
      textures.forEach((x) => x.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      el.remove();
    },
  };
}

// ------------------------------------------------------------------ the component
export default function Keyboard3D(p: {
  colors?: ReadonlyMap<number, RGB>;
  animate?: (tMs: number) => Map<number, RGB>;
  paused?: boolean;
  label: string;
  onTap?: (led: number) => void;
  onReady?: () => void;
  onUnavailable?: (why: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const live = useRef(p);
  live.current = p;
  const [tilted, setTilted] = useState(false);
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number; moved: boolean } | null>(null);
  const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    try {
      engine.current = createEngine(hostRef.current!, {
        tilted: setTilted,
        firstFrame: () => live.current.onReady?.(),
        lost: () => live.current.onUnavailable?.('The graphics driver dropped the 3D view, so it is off.'),
      });
    } catch {
      live.current.onUnavailable?.('This browser could not start WebGL, so the 3D view is off.');
    }
    return () => { engine.current?.dispose(); engine.current = null; };
  }, []);

  const animated = !!p.animate;
  useEffect(() => {
    engine.current?.source({ colors: p.colors, animate: animated ? (t) => live.current.animate?.(t) ?? null : undefined, paused: !!p.paused });
  }, [p.colors, animated, p.paused]);

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest('button') || !engine.current) return;
    const v = engine.current.view();
    drag.current = { x: e.clientX, y: e.clientY, yaw: v.yaw, pitch: v.pitch, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    engine.current?.setView(d.yaw - dx * 0.18, d.pitch + dy * 0.18);
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const led = engine.current?.pick(e.clientX, e.clientY);
    if (led != null) live.current.onTap?.(led);
  };
  const key = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = ({ ArrowLeft: [5, 0], ArrowRight: [-5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] } as Record<string, [number, number]>)[e.key];
    const en = engine.current;
    if (!en) return;
    if (step) {
      e.preventDefault();
      const v = en.view();
      en.setView(v.yaw + step[0], v.pitch + step[1]);
    } else if (e.key === 'Home') {
      e.preventDefault();
      en.home(!calm());
    }
  };

  return (
    <div
      ref={hostRef}
      className="kb3d"
      role="group"
      aria-roledescription="3D view"
      aria-label={`${p.label}. Drag or use the arrow keys to tilt it; Home turns it back.`}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => { drag.current = null; }}
      onKeyDown={key}
    >
      {tilted && (
        <button type="button" className="btn btn-ghost btn-sm kb3d-home" onClick={() => engine.current?.home(!calm())}>
          Reset view
        </button>
      )}
    </div>
  );
}
