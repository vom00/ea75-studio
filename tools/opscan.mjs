// Read-only byte-pattern scan of a 32-bit MSVC PE for instructions that store a
// "04 OP" command header into a stack buffer. Not a disassembler: it matches
// fixed instruction encodings, so results are evidence, not proof.
// Usage: node opscan.mjs <DeviceDriver.exe>
import { readFileSync } from 'node:fs';

const b = readFileSync(process.argv[2]);
const peOff = b.readUInt32LE(0x3c);
const nSec = b.readUInt16LE(peOff + 6);
const optSize = b.readUInt16LE(peOff + 20);
const imageBase = b.readUInt32LE(peOff + 24 + 28);
const secOff = peOff + 24 + optSize;
let text;
for (let i = 0; i < nSec; i++) {
  const s = secOff + i * 40;
  const name = b.toString('ascii', s, s + 8).replace(/\0+$/, '');
  if (name === '.text') text = { va: b.readUInt32LE(s + 12), raw: b.readUInt32LE(s + 20), size: b.readUInt32LE(s + 16) };
}
const va = (off) => '0x' + (imageBase + text.va + (off - text.raw)).toString(16);

const hits = {}; // op -> [{va, form, disp}]
const add = (op, off, form, disp) => ((hits[op] ??= []).push({ va: va(off), form, disp }));
const end = text.raw + text.size;
for (let i = text.raw; i < end - 12; i++) {
  // mov word [ebp+d8], imm16 : 66 C7 45 d8 04 OP
  if (b[i] === 0x66 && b[i + 1] === 0xc7 && b[i + 2] === 0x45 && b[i + 4] === 0x04) add(b[i + 5], i, 'w[ebp+d8]', b.readInt8(i + 3));
  // mov word [ebp+d32], imm16 : 66 C7 85 d32 04 OP
  if (b[i] === 0x66 && b[i + 1] === 0xc7 && b[i + 2] === 0x85 && b[i + 7] === 0x04) add(b[i + 8], i, 'w[ebp+d32]', b.readInt32LE(i + 3));
  // mov word [esp+d8], imm16 : 66 C7 44 24 d8 04 OP
  if (b[i] === 0x66 && b[i + 1] === 0xc7 && b[i + 2] === 0x44 && b[i + 3] === 0x24 && b[i + 5] === 0x04) add(b[i + 6], i, 'w[esp+d8]', b.readInt8(i + 4));
  // mov dword [ebp+d8], imm32 : C7 45 d8 04 OP xx xx
  if (b[i] === 0xc7 && b[i + 1] === 0x45 && b[i + 3] === 0x04 && b[i - 1] !== 0x66) add(b[i + 4], i, 'd[ebp+d8]', b.readInt8(i + 2));
  // mov dword [ebp+d32], imm32 : C7 85 d32 04 OP xx xx
  if (b[i] === 0xc7 && b[i + 1] === 0x85 && b[i + 6] === 0x04 && b[i - 1] !== 0x66) add(b[i + 7], i, 'd[ebp+d32]', b.readInt32LE(i + 2));
  // two byte stores to consecutive slots: C6 45 d 04 ... C6 45 d+1 OP (within 24 bytes)
  if (b[i] === 0xc6 && b[i + 1] === 0x45 && b[i + 3] === 0x04) {
    const d = b.readInt8(i + 2);
    for (let j = i + 4; j < i + 28; j++) if (b[j] === 0xc6 && b[j + 1] === 0x45 && b.readInt8(j + 2) === d + 1) { add(b[j + 3], i, 'b[ebp+d8]x2', d); break; }
  }
  if (b[i] === 0xc6 && b[i + 1] === 0x85 && b[i + 6] === 0x04) {
    const d = b.readInt32LE(i + 2);
    for (let j = i + 7; j < i + 34; j++) if (b[j] === 0xc6 && b[j + 1] === 0x85 && b.readInt32LE(j + 2) === d + 1) { add(b[j + 6], i, 'b[ebp+d32]x2', d); break; }
  }
}
const ops = Object.keys(hits).map(Number).sort((a, c) => a - c);
console.log(`image base 0x${imageBase.toString(16)}; "04 OP" header stores found for ${ops.length} distinct OP values`);
for (const op of ops) {
  const h = hits[op];
  console.log(`04 ${op.toString(16).padStart(2, '0').toUpperCase()}  x${h.length}  ` + h.slice(0, 6).map((x) => `${x.va}(${x.form})`).join(' '));
}
