// Shared by the flat keyboard and the 3D preview: the drawing's measurements, and how a key looks for the color its
// LED shows (a dark cap lit from below: the skirt takes the LED color, the top face a tint, the legend shines through).
import { BOARD_H, BOARD_W } from '../protocol/layout.ts';
import type { RGB } from '../protocol/packets.ts';

export const U = 60; // px per key unit in SVG space
export const PAD = 26;
export const GAP = 5; // visual gap inside each key cell
export const VW = BOARD_W * U + PAD * 2;
export const VH = BOARD_H * U + PAD * 2;

export type Trip = readonly [number, number, number];
export interface LookRgb { skirt: Trip; face: Trip; ink: Trip }
export interface Look { skirt: string; face: string; ink: string }

const UNLIT: LookRgb = { skirt: [43, 46, 52], face: [52, 55, 62], ink: [163, 168, 177] };
const mix = (a: Trip, b: Trip, t: number): Trip =>
  [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
const css = (t: Trip) => `rgb(${t[0]} ${t[1]} ${t[2]})`;

export const lit = (c: RGB | undefined): c is RGB => !!c && !!(c.r || c.g || c.b);

export function lookRgb(c: RGB | undefined): LookRgb {
  if (!lit(c)) return UNLIT;
  const led: Trip = [c.r, c.g, c.b];
  return { skirt: mix([40, 43, 49], led, 0.42), face: mix([50, 54, 61], led, 0.2), ink: mix(led, [255, 255, 255], 0.55) };
}

export function look(c: RGB | undefined): Look {
  const l = lookRgb(c);
  return { skirt: css(l.skirt), face: css(l.face), ink: css(l.ink) };
}
