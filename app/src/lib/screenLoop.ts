// Repeating a short screen animation inside one upload. The keyboard's screen goes black for a moment each time the
// animation starts over (seen on the EA75 Max with a 6-frame, 0.6 s GIF; the cause is in the keyboard [unverified]).
// Playing the frames several times per loop makes that happen less often. Only the list of frames handed to buildBlob
// changes; the upload format does not.
import { PAGE_LEN } from '../protocol/constants.ts';
import { LCD } from './lcdBlob.ts';

/** Measured on the EA75 Max: about 175 ms per 4 KiB page (PROTOCOL.md §4.4); rounded up. */
const SECONDS_PER_PAGE = 0.18;

/** The most times `count` frames fit in the screen's 141-frame slot (at least 1). */
export const maxRepeats = (count: number) => (count > 0 ? Math.max(1, Math.floor(LCD.MAX_FRAMES / count)) : 1);

/** The frames played `times` times in a row, capped to what fits. */
export function repeated<T>(frames: readonly T[], times: number): T[] {
  const n = Math.min(Math.max(1, Math.floor(times)), maxRepeats(frames.length));
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(...frames);
  return out;
}

/** Length of one loop on the keyboard, in ms. */
export const loopMs = (frames: readonly { delay: number }[]) => frames.reduce((s, f) => s + f.delay, 0);

/** 4 KiB pages an upload of `count` frames takes. */
export const uploadPages = (count: number) => (count ? Math.ceil((LCD.HEADER + count * LCD.W * LCD.H * 2) / PAGE_LEN) : 0);

/** Rough upload time in seconds. */
export const uploadSeconds = (count: number) => uploadPages(count) * SECONDS_PER_PAGE;

/** "0.6 s", "17 s" or "2.6 min". */
export const formatDuration = (s: number) =>
  s < 10 ? `${(Math.round(s * 10) / 10).toString()} s` : s < 60 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`;
