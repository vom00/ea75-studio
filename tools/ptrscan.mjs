// Read-only: find where GetProcAddress results for named HID functions are stored
// (push imm32 <string VA> ... mov [global], eax) and list every code reference to
// each stored pointer. Also lists references to the WriteFile/ReadFile IAT slots.
// Usage: node ptrscan.mjs <exe> <imports.json>
import { readFileSync } from 'node:fs';

const [file, importsJson] = process.argv.slice(2);
const b = readFileSync(file);
const peOff = b.readUInt32LE(0x3c);
const nSec = b.readUInt16LE(peOff + 6);
const optSize = b.readUInt16LE(peOff + 20);
const opt = peOff + 24;
const imageBase = b.readUInt32LE(opt + 28);
const secs = [];
for (let i = 0; i < nSec; i++) {
  const s = opt + optSize + i * 40;
  secs.push({ name: b.toString('ascii', s, s + 8).replace(/\0+$/, ''), vsize: b.readUInt32LE(s + 8), va: b.readUInt32LE(s + 12), rsize: b.readUInt32LE(s + 16), raw: b.readUInt32LE(s + 20) });
}
const off2va = (o) => { for (const s of secs) if (o >= s.raw && o < s.raw + s.rsize) return imageBase + s.va + (o - s.raw); return -1; };
const text = secs.find((s) => s.name === '.text');
const tEnd = text.raw + text.rsize;
const hex = (n) => '0x' + (n >>> 0).toString(16);

function refsTo(addr) {
  const out = [];
  for (let i = text.raw; i < tEnd - 6; i++) {
    if (b.readUInt32LE(i + 2) === addr && ((b[i] === 0xff && (b[i + 1] === 0x15 || b[i + 1] === 0x25)) || (b[i] === 0x8b && [0x0d, 0x15, 0x1d, 0x35, 0x3d, 0x05].includes(b[i + 1]))))
      out.push(`${hex(off2va(i))}:${b[i + 1] === 0x15 ? 'call' : b[i + 1] === 0x25 ? 'jmp' : 'load'}`);
    if (b[i] === 0xa1 && b.readUInt32LE(i + 1) === addr) out.push(`${hex(off2va(i))}:load(eax)`);
  }
  return out;
}

for (const name of ['HidD_SetFeature', 'HidD_GetFeature', 'HidD_SetOutputReport', 'HidD_GetInputReport']) {
  const idx = b.indexOf(Buffer.from(name + '\0', 'ascii'));
  if (idx < 0) { console.log(`${name}: string not present`); continue; }
  const sva = off2va(idx);
  const pushes = [];
  for (let i = text.raw; i < tEnd - 5; i++) if (b[i] === 0x68 && b.readUInt32LE(i + 1) === sva) pushes.push(i);
  for (const p of pushes) {
    let g = -1;
    for (let j = p + 5; j < p + 40; j++) if (b[j] === 0xa3) { g = b.readUInt32LE(j + 1); break; }
    const r = g > 0 ? refsTo(g) : [];
    console.log(`${name}: string ${hex(sva)}, GetProcAddress at ${hex(off2va(p))}, stored in ${hex(g)}; ${r.length} uses: ${r.join(' ')}`);
  }
}

const imp = JSON.parse(readFileSync(importsJson, 'utf8'));
// Walk the import directory again to get IAT slot addresses for WriteFile/ReadFile/DeviceIoControl.
const ddOff = opt + 96;
const impRva = b.readUInt32LE(ddOff + 8);
const rva2off = (rva) => { for (const s of secs) if (rva >= s.va && rva < s.va + Math.max(s.vsize, s.rsize)) return rva - s.va + s.raw; return -1; };
const cstr = (o) => { let e = o; while (b[e]) e++; return b.toString('latin1', o, e); };
for (let d = rva2off(impRva); b.readUInt32LE(d + 12); d += 20) {
  const dll = cstr(rva2off(b.readUInt32LE(d + 12)));
  if (dll.toUpperCase() !== 'KERNEL32.DLL') continue;
  const oft = b.readUInt32LE(d), ft = b.readUInt32LE(d + 16);
  for (let k = 0; ; k++) {
    const v = b.readUInt32LE(rva2off(oft) + k * 4);
    if (!v) break;
    if (v & 0x80000000) continue;
    const fn = cstr(rva2off(v) + 2);
    if (['WriteFile', 'ReadFile', 'DeviceIoControl'].includes(fn)) {
      const slot = imageBase + ft + k * 4;
      const r = refsTo(slot);
      console.log(`${fn}: IAT ${hex(slot)}; ${r.length} uses: ${r.join(' ')}`);
    }
  }
}
void imp;
