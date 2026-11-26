// Hardware test CLI. Uses the same protocol modules as the web app, over node-hid.
// Run: node cli/ea75.ts <command>   (Node 24 runs the TypeScript directly)
//   list                       show the keyboard's HID interfaces (sends nothing)
//   read                       04 F5: read the live per-key colors (read-only)
//   light <mode> <hex> <rainbow 0|1> <bright> <speed> [dir]
//   perkey <hex>               all keys one color (per-key mode)
//   clock                      sync the screen clock
//   dry <command...>           print the packets a command would send, send nothing
import { readFileSync, writeFileSync } from 'node:fs';
import { Runner, hexBytes } from '../src/protocol/runner.ts';
import { clockTx, lightingTx, parseTable, perKeyTx, readPerKeyTx, streamFrameTx } from '../src/protocol/packets.ts';
import type { RGB } from '../src/protocol/packets.ts';
import type { Transaction } from '../src/protocol/transaction.ts';
import { KEYS } from '../src/protocol/layout.ts';
import { devices, open } from './link.ts';

const parseHex = (h: string): RGB => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h);
  if (!m) throw new Error(`bad color ${h}`);
  const v = parseInt(m[1], 16);
  return { r: v >> 16, g: (v >> 8) & 0xff, b: v & 0xff };
};

function build(args: string[]): Transaction[] {
  const [c, ...a] = args;
  switch (c) {
    case 'read': return [readPerKeyTx()];
    case 'light': {
      const [mode, hex, rainbow, bright, speed, dir] = a;
      return [lightingTx({ mode: +mode, color: parseHex(hex), rainbow: rainbow === '1', brightness: +bright, speed: +speed, direction: +(dir ?? 0) })];
    }
    case 'perkey': {
      const col = parseHex(a[0]);
      return perKeyTx(new Map(KEYS.map((k) => [k.led, col])), +(a[1] ?? 5));
    }
    case 'table-restore': {
      // Writes a table saved by `read <file>` back with 04 23 (no mode change).
      const saved = JSON.parse(readFileSync(a[0], 'utf8')) as Record<string, string>;
      const colors = new Map(Object.entries(saved).map(([led, hex]) => [+led, parseHex(hex)]));
      return [perKeyTx(colors, 5)[1]];
    }
    case 'clock': return [clockTx(new Date(), +(a[0] ?? 1))];
    case 'stream': {
      const col = parseHex(a[0]);
      const frames = +(a[1] ?? 1);
      return Array.from({ length: frames }, () => streamFrameTx(new Map(KEYS.map((k) => [k.led, col]))));
    }
    default: throw new Error(`unknown command ${c}`);
  }
}

async function main() {
  const [c, ...rest] = process.argv.slice(2);
  if (!c || c === 'list') {
    for (const d of devices()) {
      console.log(`${d.vendorId.toString(16)}:${d.productId.toString(16)} if=${d.interface} page=${d.usagePage?.toString(16)} usage=${d.usage?.toString(16)}`);
    }
    return;
  }
  if (c === 'dry') {
    for (const tx of build(rest)) {
      console.log(`# ${tx.name}`);
      for (const s of tx.steps) {
        if (s.kind === 'cmd' || s.kind === 'data') console.log(`  ${s.kind.padEnd(4)} ${s.ack ? 'ack' : '   '} ${hexBytes(s.bytes, 64)}`);
        else console.log(`  ${s.kind}`);
      }
    }
    return;
  }
  const txs = build([c, ...rest]);
  const { link, close } = open();
  try {
    const runner = new Runner(link, { log: (l) => console.log(l), strictAck: !process.env.EA75_LOOSE });
    for (const tx of txs) {
      const r = await runner.run(tx);
      for (const a of r.acks) console.log(`  ack ${hexBytes(a, 12)}`);
      if (r.table) {
        const colors = parseTable(r.table);
        if (c === 'read' && rest[0]) {
          const obj: Record<string, string> = {};
          for (const [led, v] of colors) obj[led] = [v.r, v.g, v.b].map((x) => x.toString(16).padStart(2, '0')).join('');
          writeFileSync(rest[0], JSON.stringify(obj, null, 1));
          console.log(`  saved ${colors.size} entries to ${rest[0]}`);
        }
        console.log(`  table: ${r.table.length} bytes, ${colors.size} LEDs`);
        const byKey = KEYS.map((k) => { const v = colors.get(k.led); return `${k.label}=${v ? [v.r, v.g, v.b].map((x) => x.toString(16).padStart(2, '0')).join('') : '--'}`; });
        console.log('  ' + byKey.join(' '));
      }
    }
  } finally {
    close();
  }
}

main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
