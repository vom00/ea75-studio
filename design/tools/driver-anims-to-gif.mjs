// Turns the animations saved by the official EA75MAX Driver into GIFs, so EA75 Studio can import them.
// Read-only: it reads a COPY of the driver's database and the frame PNGs; nothing of the driver is changed.
//   node design/tools/driver-anims-to-gif.mjs <copy of EA75MAX_datav1.db> <...\EA75MAX Driver Files\led\EA75MAX> <outDir>
// The driver keeps each animation as indexed-colour PNG frames plus per-frame delays (t_ledlayer_data, t_ledframe_data).
// Each frame becomes a GIF frame with its own palette, so the colours carry over exactly.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';

const [dbPath, ledDir, outDir] = process.argv.slice(2);
if (!outDir) { console.error('usage: driver-anims-to-gif.mjs <db copy> <led dir> <out dir>'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });

/** Indexed PNG -> { w, h, idx: Uint8Array, pal: number[][] } */
function readPng(buf) {
  let p = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, pal = [];
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), t = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; type = d[9]; interlace = d[12]; }
    else if (t === 'PLTE') for (let i = 0; i < d.length; i += 3) pal.push([d[i], d[i + 1], d[i + 2]]);
    else if (t === 'IDAT') idat.push(d);
    else if (t === 'IEND') break;
    p += 12 + len;
  }
  if (type !== 3 || interlace) throw new Error(`unsupported PNG (colour type ${type}, interlace ${interlace})`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = Math.ceil((w * depth) / 8), bpp = 1;
  const rows = new Uint8Array(stride * h);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = rows.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[x] = v & 0xff;
    }
    prev = cur;
  }
  const idx = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const bit = x * depth, byte = rows[y * stride + (bit >> 3)];
    idx[y * w + x] = depth === 8 ? byte : (byte >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
  }
  return { w, h, idx, pal };
}

/** GIF LZW for one frame's indices. */
function lzw(idx, minCode) {
  const out = [];
  let cur = 0, bits = 0, size = minCode + 1;
  const clear = 1 << minCode, eoi = clear + 1;
  const put = (code) => { cur |= code << bits; bits += size; while (bits >= 8) { out.push(cur & 0xff); cur >>>= 8; bits -= 8; } };
  let dict = new Map(), next = eoi + 1;
  put(clear);
  let prefix = idx[0];
  for (let i = 1; i < idx.length; i++) {
    const k = idx[i], key = prefix * 4096 + k, hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    put(prefix);
    if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; }
    else { put(clear); dict = new Map(); next = eoi + 1; size = minCode + 1; }
    prefix = k;
  }
  put(prefix); put(eoi);
  if (bits > 0) out.push(cur & 0xff);
  return out;
}

function gif(frames) {
  const { w, h } = frames[0];
  const b = [];
  const u16 = (v) => b.push(v & 0xff, v >> 8);
  b.push(...Buffer.from('GIF89a')); u16(w); u16(h); b.push(0x00, 0, 0); // no global palette
  b.push(0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0); // loop forever
  for (const f of frames) {
    if (f.w !== w || f.h !== h) throw new Error('frame sizes differ');
    let bitsPal = 1; while ((1 << bitsPal) < Math.max(2, f.pal.length)) bitsPal++;
    b.push(0x21, 0xf9, 4, 0x04); u16(Math.max(2, Math.round(f.delay / 10))); b.push(0, 0); // disposal 1, delay in 1/100 s
    b.push(0x2c); u16(0); u16(0); u16(w); u16(h); b.push(0x80 | (bitsPal - 1));
    for (let i = 0; i < 1 << bitsPal; i++) b.push(...(f.pal[i] ?? [0, 0, 0]));
    const minCode = Math.max(2, bitsPal);
    const data = lzw(f.idx, minCode);
    b.push(minCode);
    for (let i = 0; i < data.length; i += 255) { const n = Math.min(255, data.length - i); b.push(n, ...data.slice(i, i + n)); }
    b.push(0);
  }
  b.push(0x3b);
  return Buffer.from(b);
}

const db = new DatabaseSync(dbPath, { readOnly: true });
const layers = db.prepare('select led_id, name, frame_size, file_dir from t_ledlayer_data order by led_id').all();
const framesOf = db.prepare('select file_name, delay_time from t_ledframe_data where led_id = ? order by frame_index');
const label = (stamp) => { const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/.exec(stamp); return m ? `EA75MAX ${m[1]}-${m[2]}-${m[3]} ${m[4]}.${m[5]}.${m[6]}` : `EA75MAX ${stamp}`; };
const report = [];
for (const L of layers) {
  const rows = framesOf.all(L.led_id);
  const frames = rows.map((r) => ({ ...readPng(fs.readFileSync(path.join(ledDir, L.file_dir, r.file_name))), delay: r.delay_time }));
  const file = path.join(outDir, `${label(L.name)}.gif`);
  fs.writeFileSync(file, gif(frames));
  report.push({ file: path.basename(file), frames: frames.length, size: `${frames[0].w}x${frames[0].h}`, delays: [...new Set(rows.map((r) => r.delay_time))].join('/') });
}
console.log(JSON.stringify(report, null, 1));
