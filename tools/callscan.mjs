// Read-only: find every direct call (E8 rel32) to a given function VA in a PE32 .text,
// and show the last packet-header stores (word/byte immediates into [ebp+disp]) in the
// 96 bytes before each call. Evidence for which command headers reach the HID send path.
// Usage: node callscan.mjs <exe> <targetVA hex> [targetVA hex ...]
import { readFileSync } from 'node:fs';

const [file, ...targets] = process.argv.slice(2);
const b = readFileSync(file);
const peOff = b.readUInt32LE(0x3c);
const nSec = b.readUInt16LE(peOff + 6);
const optSize = b.readUInt16LE(peOff + 20);
const imageBase = b.readUInt32LE(peOff + 24 + 28);
const secOff = peOff + 24 + optSize;
let text;
for (let i = 0; i < nSec; i++) {
  const s = secOff + i * 40;
  if (b.toString('ascii', s, s + 8).replace(/\0+$/, '') === '.text')
    text = { va: b.readUInt32LE(s + 12), raw: b.readUInt32LE(s + 20), size: b.readUInt32LE(s + 16) };
}
const off2va = (o) => imageBase + text.va + (o - text.raw);
const hex = (n, w = 2) => n.toString(16).toUpperCase().padStart(w, '0');

for (const t of targets.map((x) => parseInt(x, 16))) {
  const calls = [];
  for (let i = text.raw; i < text.raw + text.size - 5; i++) {
    if (b[i] !== 0xe8) continue;
    if (off2va(i) + 5 + b.readInt32LE(i + 1) === t) calls.push(i);
  }
  console.log(`== ${calls.length} calls to 0x${t.toString(16)}`);
  for (const c of calls) {
    const stores = [];
    for (let i = Math.max(text.raw, c - 96); i < c; i++) {
      if (b[i] === 0x66 && b[i + 1] === 0xc7 && b[i + 2] === 0x45) stores.push(`[${b.readInt8(i + 3)}]=${hex(b[i + 4])} ${hex(b[i + 5])}`);
      else if (b[i] === 0x66 && b[i + 1] === 0xc7 && b[i + 2] === 0x85) stores.push(`[${b.readInt32LE(i + 3)}]=${hex(b[i + 7])} ${hex(b[i + 8])}`);
      else if (b[i] === 0xc6 && b[i + 1] === 0x45 && b.readInt8(i + 2) !== -4) stores.push(`b[${b.readInt8(i + 2)}]=${hex(b[i + 3])}`);
      else if (b[i] === 0xc6 && b[i + 1] === 0x85) stores.push(`b[${b.readInt32LE(i + 2)}]=${hex(b[i + 6])}`);
    }
    console.log(`  call @0x${off2va(c).toString(16)}  ${stores.slice(-4).join('  ') || '(no immediate header stores in 96 bytes)'}`);
  }
}
