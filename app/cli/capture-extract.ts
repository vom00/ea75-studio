// Pulls whole transactions the official app sent (passive hook log) into test/fixtures/captured.json, so the unit tests
// can compare our packet builders with them byte for byte.
// Run: node cli/capture-extract.ts [../analysis/captures/hook-session.jsonl]
// Each case names one line inside a transaction (an "anchor"); the transaction is every 64-byte SetFeature on the
// command interface from the begin (04 18 / 04 19, or 04 F5 for a read) before it through the commit (04 02) after
// it, plus an apply (04 F0) when that comes next.
import { readFileSync, writeFileSync } from 'node:fs';

const CASES: { id: string; anchor: number; what: string }[] = [
  { id: 'clock', anchor: 147, what: 'Clock sync at start-up, 2026-11-25 16:39:37 (Wed)' },
  { id: 'light-singleoff', anchor: 175, what: 'SingleOff, color FE 2A 22, rainbow, brightness 5, speed 5' },
  { id: 'read', anchor: 190, what: 'Live color read (04 F5)' },
  { id: 'scroll-dir0', anchor: 2094, what: 'Scrolling picked from the list (stored direction 0)' },
  { id: 'scroll-up', anchor: 13507, what: 'Scrolling, up arrow' },
  { id: 'scroll-down', anchor: 14040, what: 'Scrolling, down arrow' },
  { id: 'roll-right', anchor: 16799, what: 'Rolling picked (right, 0)' },
  { id: 'roll-left', anchor: 18088, what: 'Rolling, left arrow' },
  { id: 'opt-win', anchor: 21619, what: 'Options: Disable Windows key on' },
  { id: 'opt-none', anchor: 21644, what: 'Options: all locks off' },
  { id: 'opt-altf4', anchor: 21669, what: 'Options: Disable Alt+F4 on' },
  { id: 'opt-alttab', anchor: 21719, what: 'Options: Disable Alt+Tab on' },
  { id: 'opt-nosleep', anchor: 21769, what: 'Options: sleep No Sleep' },
  { id: 'opt-level1', anchor: 21819, what: 'Options: key response level 1' },
  { id: 'opt-fntoggle', anchor: 22061, what: 'Options: Fn Toggle' },
  { id: 'layer-pause', anchor: 21889, what: 'Top layer: right Alt (index 95) = Pause' },
  { id: 'layer-disabled', anchor: 21953, what: 'Top layer: right Alt disabled' },
  { id: 'layer-default', anchor: 21990, what: 'Top layer: all keys default' },
  { id: 'macro-a', anchor: 22111, what: 'One macro: A down 10 ms, A up 10 ms' },
];

const file = process.argv[2] ?? '../analysis/captures/hook-session.jsonl';
const lines = readFileSync(file, 'utf8').split('\n');
const sets = new Map<number, string>(); // line -> 64-byte hex (report ID dropped)
lines.forEach((l, i) => {
  if (!l.includes('"HidD_SetFeature"')) return;
  const e = JSON.parse(l) as { iface: string; data: string };
  if (e.iface === 'mi_03') sets.set(i, e.data.slice(2));
});
const order = [...sets.keys()];
const op = (hex: string) => (hex.startsWith('04') ? hex.slice(2, 4) : null);

const out = CASES.map((c) => {
  let k = order.indexOf(c.anchor);
  if (k < 0) throw new Error(`${c.id}: line ${c.anchor} is not a command-interface SetFeature`);
  while (k > 0 && !['18', '19', 'f5'].includes(op(sets.get(order[k])!) ?? '')) k--;
  const packets: string[] = [];
  for (let j = k; j < order.length; j++) {
    const hex = sets.get(order[j])!;
    packets.push(hex);
    if (op(hex) === '02') {
      if (op(sets.get(order[j + 1]) ?? '') === 'f0') packets.push(sets.get(order[j + 1])!);
      break;
    }
  }
  return { id: c.id, what: c.what, line: order[k], packets };
});
writeFileSync('test/fixtures/captured.json', JSON.stringify({ source: 'analysis/captures/hook-session.jsonl', cases: out }, null, 1) + '\n');
for (const c of out) console.log(`${c.id.padEnd(16)} line ${c.line}: ${c.packets.length} packets (${c.packets.map((p) => p.slice(0, 4)).join(' ')})`);
