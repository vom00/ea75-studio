// Read-only PE32 scanner: import table + ASCII/UTF-16LE strings.
// Usage: node pe-scan.mjs <file.exe|dll> <outdir>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';

const [file, outDir] = process.argv.slice(2);
const b = readFileSync(file);
const peOff = b.readUInt32LE(0x3c);
if (b.toString('ascii', peOff, peOff + 4) !== 'PE\0\0') throw new Error('not PE');
const nSec = b.readUInt16LE(peOff + 6);
const optSize = b.readUInt16LE(peOff + 20);
const opt = peOff + 24;
const magic = b.readUInt16LE(opt);
const is64 = magic === 0x20b;
const ddOff = opt + (is64 ? 112 : 96);
const secOff = opt + optSize;
const sections = [];
for (let i = 0; i < nSec; i++) {
  const s = secOff + i * 40;
  sections.push({
    name: b.toString('ascii', s, s + 8).replace(/\0+$/, ''),
    vsize: b.readUInt32LE(s + 8), va: b.readUInt32LE(s + 12),
    rawSize: b.readUInt32LE(s + 16), raw: b.readUInt32LE(s + 20),
  });
}
const rva2off = (rva) => {
  for (const s of sections) if (rva >= s.va && rva < s.va + Math.max(s.vsize, s.rawSize)) return rva - s.va + s.raw;
  return -1;
};
const cstr = (off) => { let e = off; while (e < b.length && b[e]) e++; return b.toString('latin1', off, e); };

// Imports
const impRva = b.readUInt32LE(ddOff + 8);
const imports = {};
if (impRva) {
  for (let d = rva2off(impRva); ; d += 20) {
    const oft = b.readUInt32LE(d), nameRva = b.readUInt32LE(d + 12), ft = b.readUInt32LE(d + 16);
    if (!nameRva) break;
    const dll = cstr(rva2off(nameRva));
    const fns = [];
    let t = rva2off(oft || ft);
    for (;; t += is64 ? 8 : 4) {
      const v = is64 ? Number(b.readBigUInt64LE(t) & 0x7fffffffffffffffn) : b.readUInt32LE(t);
      const ord = is64 ? (b.readBigUInt64LE(t) >> 63n) === 1n : (v & 0x80000000) !== 0;
      if (!v && !ord) break;
      fns.push(ord ? `#${v & 0xffff}` : cstr(rva2off(v) + 2));
    }
    imports[dll] = fns;
  }
}

// Exports (names only)
const expRva = b.readUInt32LE(ddOff);
const exportsList = [];
if (expRva) {
  const e = rva2off(expRva);
  const n = b.readUInt32LE(e + 24), namesRva = b.readUInt32LE(e + 32);
  for (let i = 0; i < n; i++) exportsList.push(cstr(rva2off(b.readUInt32LE(rva2off(namesRva) + i * 4))));
}

// Strings (min length 5)
const strings = [];
const MIN = 5;
let run = [];
for (let i = 0; i <= b.length; i++) {
  const c = b[i];
  if (i < b.length && c >= 0x20 && c < 0x7f) run.push(c);
  else { if (run.length >= MIN) strings.push(`A 0x${(i - run.length).toString(16)} ${Buffer.from(run).toString('ascii')}`); run = []; }
}
for (const start of [0, 1]) {
  let s = '', at = -1;
  for (let i = start; i + 1 < b.length; i += 2) {
    const cu = b.readUInt16LE(i);
    const ok = (cu >= 0x20 && cu < 0x7f) || (cu >= 0x4e00 && cu <= 0x9fff);
    if (ok) { if (!s) at = i; s += String.fromCharCode(cu); }
    else { if (s.length >= MIN) strings.push(`W 0x${at.toString(16)} ${s}`); s = ''; }
  }
}

mkdirSync(outDir, { recursive: true });
const base = basename(file);
writeFileSync(join(outDir, `${base}.imports.json`), JSON.stringify({ sections, imports, exports: exportsList }, null, 2));
writeFileSync(join(outDir, `${base}.strings.txt`), strings.join('\n'));
console.log(`${base}: ${sections.length} sections, ${Object.keys(imports).length} import DLLs, ${exportsList.length} exports, ${strings.length} strings`);
for (const [dll, fns] of Object.entries(imports)) console.log(`  ${dll} (${fns.length})`);
