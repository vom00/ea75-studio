// Real-keyboard checks for the commands PROTOCOL.md labels DEVICE (lighting 04 13, per-key read 04 F5, stream 04 20).
// Run: node cli/hwtest.ts <modes|bright|dir|stream|streamcheck|config|screen|restore|all> [out.json]
// Every step is acked and checksum-checked by the Runner; results go to the console and, with a path, to JSON.
// It ends by restoring the effect that was on the keyboard before (Phase 3 notes): Single Off, #222AFE, rainbow,
// brightness 5, speed 5, direction 0.
import { writeFileSync } from 'node:fs';
import { Runner } from '../src/protocol/runner.ts';
import { keyLayerTx, lcdUploadTx, lightingTx, macrosTx, optionsTx, parseTable, readPerKeyTx, streamFrameTx } from '../src/protocol/packets.ts';
import { buildBlob } from '../src/lib/lcdBlob.ts';
import { bandsRgba } from './screen-test-frames.ts';
import type { LightingSettings, RGB } from '../src/protocol/packets.ts';
import { KEYS } from '../src/protocol/layout.ts';
import { TABLE_BYTES } from '../src/protocol/constants.ts';
import { ONBOARD } from '../src/lib/effects.ts';
import { open } from './link.ts';

// The official app's own SingleOff packet (CAPTURE) carries color FE 2A 22; with rainbow on the color isn't shown.
const RESTORE: LightingSettings = { mode: 3, color: { r: 0xfe, g: 0x2a, b: 0x22 }, rainbow: true, brightness: 5, speed: 5, direction: 0 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex = (c?: RGB) => (c ? [c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, '0')).join('') : '------');

function hue(c: RGB | undefined): number | null {
  if (!c) return null; // the key was missing from the read
  const r = c.r / 255, g = c.g / 255, b = c.b / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (mx < 0.08 || d < 0.15) return null; // too dark or too grey to have a hue
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const wrap = (d: number) => ((d + 540) % 360) - 180;
const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

/** Hue slope along x and y (degrees per key unit) and the mean hue change between two reads. */
function motion(a: Map<number, RGB>, b: Map<number, RGB>) {
  const gx: number[] = [], gy: number[] = [], dh: number[] = [];
  const cx = (k: (typeof KEYS)[number]) => k.x + k.w / 2;
  for (const k of KEYS) {
    const ha = hue(a.get(k.led)), hb = hue(b.get(k.led));
    if (ha !== null && hb !== null) dh.push(wrap(hb - ha));
    if (ha === null) continue;
    const right = KEYS.filter((o) => o.row === k.row && cx(o) > cx(k)).sort((p, q) => cx(p) - cx(q))[0];
    if (right) { const hr = hue(a.get(right.led)); if (hr !== null) gx.push(wrap(hr - ha) / (cx(right) - cx(k))); }
    const below = KEYS.filter((o) => o.row === k.row + 1).sort((p, q) => Math.abs(cx(p) - cx(k)) - Math.abs(cx(q) - cx(k)))[0];
    if (below && Math.abs(cx(below) - cx(k)) < 0.6) { const hd = hue(a.get(below.led)); if (hd !== null) gy.push(wrap(hd - ha) / (below.y - k.y)); }
  }
  return { gx: +mean(gx).toFixed(1), gy: +mean(gy).toFixed(1), dh: +mean(dh).toFixed(1), hued: dh.length };
}

function summary(t: Map<number, RGB>) {
  const vals = KEYS.map((k) => t.get(k.led) ?? { r: 0, g: 0, b: 0 });
  const lit = vals.filter((c) => c.r + c.g + c.b > 30).length;
  const distinct = new Set(vals.map((c) => hex(c))).size;
  const avg = { r: Math.round(mean(vals.map((c) => c.r))), g: Math.round(mean(vals.map((c) => c.g))), b: Math.round(mean(vals.map((c) => c.b))) };
  return { lit, distinct, avg: hex(avg), esc: hex(t.get(1)), space: hex(t.get(94)) };
}
const changed = (a: Map<number, RGB>, b: Map<number, RGB>) => KEYS.filter((k) => hex(a.get(k.led)) !== hex(b.get(k.led))).length;

async function main() {
  const [what = 'all', out] = process.argv.slice(2);
  const { link, close } = open();
  const debug = !!process.env.EA75_DEBUG;
  const traced = debug
    ? { ...link,
        sendFeature: async (d: Uint8Array) => { console.log('  > ' + Buffer.from(d.subarray(0, 12)).toString('hex')); return link.sendFeature(d); },
        receiveFeature: async () => { const r = await link.receiveFeature(); console.log('  < ' + Buffer.from(r.subarray(0, 12)).toString('hex')); return r; } }
    : link;
  // EA75_PRECISE=1 waits by polling the clock, so short gaps really are 2-5 ms instead of Windows' ~15.6 ms tick.
  const precise = async (ms: number) => {
    const end = performance.now() + ms;
    if (ms > 20) await sleep(ms - 16);
    while (performance.now() < end) await new Promise((r) => setImmediate(r));
  };
  const runner = new Runner(traced, { strictAck: true, log: debug ? (l) => console.log(l) : undefined, sleep: process.env.EA75_PRECISE ? precise : undefined });
  const loose = new Runner(traced, { strictAck: false, sleep: process.env.EA75_PRECISE ? precise : undefined });
  const status = (acks: Uint8Array[]) => acks.map((a) => `${a[1].toString(16).padStart(2, '0')}:${a[3]}`).join(' ');
  const results: Record<string, unknown> = { at: new Date().toISOString() };
  // Before the 04 F5 count fix the keyboard now and then refused a read (status 0, no table); kept as one retry.
  let readRetries = 0;
  const read = async () => {
    for (let i = 0; i < 2; i++) {
      const r = await runner.run(readPerKeyTx());
      if (r.table && r.table.length >= TABLE_BYTES) return parseTable(r.table);
      readRetries++;
    }
    return new Map<number, RGB>();
  };
  const light = async (s: LightingSettings) => {
    const t0 = performance.now();
    const r = await runner.run(lightingTx(s));
    return { ms: Math.round(performance.now() - t0), checksum: r.checksum, warnings: r.warnings };
  };
  try {
    if (what === 'afterread') {
      // Does a write that follows a 04 F5 read get acked, given a gap of EA75_GAP ms (default 3000)?
      const gap = +(process.env.EA75_GAP ?? 3000);
      const steps: Record<string, unknown>[] = [];
      const green = { mode: 1, color: { r: 0, g: 255, b: 0 }, rainbow: false, brightness: 5, speed: 3, direction: 0 };
      const rt = readPerKeyTx();
      // EA75_NOCOMMIT=1 leaves out the closing 04 02 (it is answered with status 0 anyway).
      if (process.env.EA75_NOCOMMIT) rt.steps = rt.steps.filter((s) => !(s.kind === 'cmd' && s.bytes[1] === 0x02));
      const r0 = await loose.run(rt);
      steps.push({ step: 'read', status: status(r0.acks), ...summary(r0.table ? parseTable(r0.table) : new Map()) });
      await sleep(gap);
      const w1 = await loose.run(lightingTx(green));
      steps.push({ step: `write green ${gap} ms after the read`, status: status(w1.acks), checksum: w1.checksum });
      console.log(JSON.stringify(steps.at(-1)));
      await sleep(600);
      const w2 = await loose.run(lightingTx({ ...green, color: { r: 0, g: 0, b: 255 } }));
      steps.push({ step: 'write blue (no read before it)', status: status(w2.acks), checksum: w2.checksum });
      for (const s of steps) console.log(JSON.stringify(s));
      results.afterread = steps;
    }
    if (what === 'config') {
      // Our own options, key layer and macro packets, each byte-identical to one the official app sent and that is still
      // the keyboard's state (captured: level 2, 1 min, no locks, Momentary; top layer all default; one macro, A).
      // Nothing on the keyboard changes; this checks that it acks our sends and echoes our data checksums.
      const rows = [];
      const txs = [
        optionsTx({ disableAltTab: false, disableAltF4: false, disableWin: false, fnSwitch: false, sleep: 1, response: 2 }),
        keyLayerTx('top', new Map()),
        macrosTx([{ name: 'New Macro 1', steps: [{ event: 'keyDown', code: 0x04, delayMs: 10 }, { event: 'keyUp', code: 0x04, delayMs: 10 }] }]),
      ];
      for (const tx of txs) {
        const t0 = performance.now();
        const r = await runner.run(tx);
        const row = { tx: tx.name, ms: Math.round(performance.now() - t0), status: status(r.acks), checksum: r.checksum, warnings: r.warnings };
        console.log(JSON.stringify(row));
        rows.push(row);
        await sleep(300);
      }
      results.config = rows;
    }
    if (what === 'screen') {
      // Our own screen upload of a single picture unlike the official app's test upload (bands red, green, blue,
      // yellow from the top; white mark top-left), so a look at the screen tells whose upload it shows.
      const blob = buildBlob([{ rgba: bandsRgba(), delay: 100 }], true);
      const tx = lcdUploadTx(blob);
      const t0 = performance.now();
      const r = await runner.run(tx);
      const acks = r.pageAcks ?? [];
      const row = {
        tx: tx.name, ms: Math.round(performance.now() - t0), status: status(r.acks), checksum: r.checksum,
        pagesAnswered: acks.filter(Boolean).length, pages: acks.length,
        firstAnswer: acks.find(Boolean) ? Buffer.from(acks.find(Boolean)!.subarray(0, 8)).toString('hex') : null,
        answers: [...new Set(acks.map((a) => (a ? Buffer.from(a.subarray(0, 8)).toString('hex') : 'none')))],
        warnings: r.warnings,
      };
      console.log(JSON.stringify(row));
      results.screen = row;
    }
    if (what === 'modes' || what === 'all') {
      const rows = [];
      for (const m of ONBOARD) {
        const sent = await light({ mode: m.mode, color: { r: 255, g: 128, b: 0 }, rainbow: false, brightness: 5, speed: 3, direction: 0 });
        await sleep(700);
        const a = await read();
        await sleep(250);
        const b = await read();
        const row = { mode: m.mode, name: m.name, ...sent, ...summary(a), changedBetweenReads: changed(a, b) };
        console.log(JSON.stringify(row));
        rows.push(row);
      }
      results.modes = rows;
    }
    if (what === 'bright' || what === 'all') {
      const rows = [];
      for (let br = 0; br <= 5; br++) {
        await light({ mode: 1, color: { r: 255, g: 255, b: 255 }, rainbow: false, brightness: br, speed: 3, direction: 0 });
        await sleep(400);
        const row = { brightness: br, ...summary(await read()) };
        console.log(JSON.stringify(row));
        rows.push(row);
      }
      results.brightness = rows;
    }
    if (what === 'dir' || what === 'all') {
      const rows = [];
      const plan = [0, 5].flatMap((speed) => [0, 1, 2, 3].map((dir) => ({ mode: 10, speed, dir })))
        .concat([11, 12, 16, 18].flatMap((mode) => [0, 1].map((dir) => ({ mode, speed: 0, dir }))));
      for (const { mode, speed, dir } of plan) {
        const name = ONBOARD.find((m) => m.mode === mode)!.name;
        {
          await light({ mode, color: { r: 255, g: 0, b: 0 }, rainbow: true, brightness: 5, speed, direction: dir });
          await sleep(900);
          const a = await read();
          const b = await read();
          const row = { mode, name, speed, dir, ...motion(a, b), changed: changed(a, b) };
          console.log(JSON.stringify(row));
          rows.push(row);
        }
      }
      results.direction = rows;
    }
    if (what === 'streamcheck') {
      // Can the 8 un-acked data packets go out back to back? Each burst ends on a frame with a different color on every
      // key; the 04 F5 read-back must match that frame exactly (stream frames read back unscaled, Phase 3).
      const rows = [];
      const pattern = (f: number) => new Map(KEYS.map((k, i) => [k.led, { r: (i * 37 + f * 11) & 0xff, g: (i * 53 + f * 29) & 0xff, b: (i * 97 + f * 7) & 0xff }]));
      // EA75_CMDPACE overrides the wait before the header / commit and their read-backs (default STREAM.CMD_PACE).
      const cmdPace = process.env.EA75_CMDPACE ? +process.env.EA75_CMDPACE : undefined;
      for (const dataPace of [2, 1, 0]) {
        for (let burst = 0; burst < 3; burst++) {
          const N = 20;
          let t0 = 0;
          let last = new Map<number, RGB>();
          for (let f = 0; f < N; f++) {
            last = pattern(burst * 100 + f + dataPace * 1000);
            const tx = streamFrameTx(last);
            tx.steps = tx.steps.map((s) => (s.kind === 'data' ? { ...s, pace: dataPace } : s.kind === 'cmd' && cmdPace !== undefined ? { ...s, pace: cmdPace } : s));
            await runner.run(tx);
            if (f === 0) t0 = performance.now(); // time from the second frame, so start-up is not counted
          }
          const ms = performance.now() - t0;
          const got = await read();
          const wrong = KEYS.filter((k) => { const a = last.get(k.led)!, b = got.get(k.led); return !b || Math.abs(a.r - b.r) > 2 || Math.abs(a.g - b.g) > 2 || Math.abs(a.b - b.b) > 2; }).length;
          const row = { cmdPace: cmdPace ?? 'default', dataPace, burst, perFrameMs: +(ms / (N - 1)).toFixed(1), fps: +(((N - 1) * 1000) / ms).toFixed(1), keysWrong: wrong };
          console.log(JSON.stringify(row));
          rows.push(row);
        }
      }
      results.streamcheck = rows;
    }
    if (what === 'stream' || what === 'all') {
      const N = 40;
      const red = new Map(KEYS.map((k) => [k.led, { r: 255, g: 0, b: 0 }]));
      const blue = new Map(KEYS.map((k) => [k.led, { r: 0, g: 0, b: 255 }]));
      const t0 = performance.now();
      for (let i = 0; i < N; i++) await runner.run(streamFrameTx(i % 2 ? blue : red));
      const ms = performance.now() - t0;
      const after = summary(await read());
      const row = { frames: N, ms: Math.round(ms), perFrameMs: +(ms / N).toFixed(1), maxFps: +((N * 1000) / ms).toFixed(1), lastFrameReadback: after };
      console.log(JSON.stringify(row));
      results.stream = row;
    }
  } catch (e) {
    console.error('FAILED: ' + String((e as Error)?.stack ?? e));
    results.error = String((e as Error)?.message ?? e);
    process.exitCode = 1;
  } finally {
    await sleep(500);
    // A loose runner, so a status-0 reply cannot stop the restore; the statuses are reported.
    const t0 = performance.now();
    let rr;
    try { rr = await runner.run(lightingTx(RESTORE)); } catch { await sleep(3000); rr = await runner.run(lightingTx(RESTORE)); }
    const r = { ms: Math.round(performance.now() - t0), checksum: rr.checksum, status: status(rr.acks) };
    await sleep(400);
    const s = summary(await read());
    console.log(JSON.stringify({ restored: 'Single Off #FE2A22 rainbow B5 S5 D0', ...r, ...s }));
    results.restored = { ...r, ...s };
    results.readRetries = readRetries;
    console.log(JSON.stringify({ readRetries }));
    if (out) writeFileSync(out, JSON.stringify(results, null, 1));
    close();
  }
}

main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
