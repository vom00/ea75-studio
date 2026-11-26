// Prints the official app's HID writes from the passive hook log, starting at a line number (0-based).
// Usage: node tools/hook/show.mjs [fromLine] [log]   (fromLine defaults to 0)
// Each SetFeature is shown without the report-ID byte and with trailing zeros cut; its GetFeature reply status follows.
import { readFileSync } from 'node:fs';

const [from = '0', file = 'analysis/captures/hook-session.jsonl'] = process.argv.slice(2);
const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
const trim = (hex) => hex.slice(2).replace(/(00)+$/, '').match(/../g)?.join(' ') ?? '';
let last = 0;
for (let i = +from; i < lines.length; i++) {
  let e;
  try { e = JSON.parse(lines[i]); } catch { continue; }
  const dt = last ? `+${e.t - last}`.padStart(6) : '      ';
  if (e.t) last = e.t;
  if (e.ev === 'HidD_SetFeature') console.log(`${i} ${dt} SET ${e.iface} ${trim(e.data)}`);
  else if (e.ev === 'ioctl-out' && e.code === 'b0192') console.log(`${i} ${dt} GOT ${e.iface} ${trim(e.out).slice(0, 47)}`);
  else if (e.ev === 'WriteFile' || e.ev === 'hid_write') console.log(`${i} ${dt} WRITE ${e.iface} ${e.n ?? ''} bytes ${(e.data ?? '').slice(0, 40)}`);
  else if (e.ev !== 'ioctl') console.log(`${i} ${dt} ${e.ev} ${e.iface ?? ''}`);
}
console.log(`-- ${lines.length} lines`);
