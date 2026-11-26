// Rebuilds the screen upload the official app sent (passive hook log), saves it as a test fixture, renders its frames
// to PNG, and compares it with what our encoder builds for the same frames (cli/screen-test-frames.ts).
// Run: node cli/screen-capture.ts [../analysis/captures/hook-screen.jsonl]
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { buildBlob, LCD } from '../src/lib/lcdBlob.ts';
import { DELAYS, testRgba } from './screen-test-frames.ts';

const file = process.argv[2] ?? '../analysis/captures/hook-screen.jsonl';
const events = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { ev: string; iface?: string; data?: string });
const cmds = events.filter((e) => e.ev === 'HidD_SetFeature' && e.iface === 'mi_03').map((e) => e.data!.slice(2, 130));
const pages = events.filter((e) => e.ev === 'WriteFile' && e.iface === 'mi_02').map((e) => Buffer.from(e.data!.slice(2), 'hex'));
const head = cmds.find((c) => c.startsWith('0472'))!;
const blob = Buffer.concat(pages);
console.log(`header ${head.slice(0, 20)}: arg 0x${head.slice(4, 6)}, ${parseInt(head.slice(18, 20) + head.slice(16, 18), 16)} pages announced, ${pages.length} sent (${pages.map((p) => p.length).join(',').replace(/(4096,)+/, '4096 x ')})`);
writeFileSync('test/fixtures/screen-upload.bin', blob);

// Header: frame count, delays (2 ms units), then whatever fills the rest of the 256 bytes.
const n = blob[0];
const fill = [...blob.subarray(1 + n, LCD.HEADER)];
console.log(`frames ${n}, delays ${[...blob.subarray(1, 1 + n)].map((d) => `${d} (${d * 2} ms)`).join(', ')}, rest of header all ${fill.every((v) => v === 0xff) ? 'FF' : fill.every((v) => v === 0) ? '00' : 'mixed'}`);

// Frames as PNG, read as RGB565 LE rows of 135, top-down.
const png = (w: number, h: number, rgb: Uint8Array) => {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.subarray(y * w * 3, (y + 1) * w * 3)).copy(raw, y * (w * 3 + 1) + 1);
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(t));
    return Buffer.concat([len, t, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
const frameBytes = LCD.W * LCD.H * 2;
for (let f = 0; f < n; f++) {
  const rgb = new Uint8Array(LCD.W * LCD.H * 3);
  for (let p = 0; p < LCD.W * LCD.H; p++) {
    const v = blob.readUInt16LE(LCD.HEADER + f * frameBytes + p * 2);
    rgb[p * 3] = ((v >> 11) * 255) / 31; rgb[p * 3 + 1] = (((v >> 5) & 63) * 255) / 63; rgb[p * 3 + 2] = ((v & 31) * 255) / 31;
  }
  writeFileSync(`../analysis/captures/screen-upload-frame${f + 1}.png`, png(LCD.W, LCD.H, rgb));
}
const end = LCD.HEADER + n * frameBytes;
console.log(`padding after the frames (${blob.length - end} bytes): ${blob.subarray(end).every((v) => v === 0xff) ? 'all FF' : 'not all FF'}`);

// Ours for the same frames.
const ours = buildBlob([0, 1].map((f) => ({ rgba: testRgba(f as 0 | 1), delay: DELAYS[f] })), true);
const diffs: number[] = [];
for (let i = 0; i < Math.max(ours.length, blob.length); i++) if (ours[i] !== blob[i]) diffs.push(i);
console.log(`ours ${ours.length} bytes vs captured ${blob.length}: ${diffs.length} bytes differ` +
  (diffs.length ? ` (first ${diffs[0]}, last ${diffs.at(-1)}; in header: ${diffs.filter((i) => i < LCD.HEADER).length}, in frames: ${diffs.filter((i) => i >= LCD.HEADER && i < end).length}, after: ${diffs.filter((i) => i >= end).length})` : ''));
