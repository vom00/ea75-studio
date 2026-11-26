// Extract the key -> LED index map (protocol data only) from the official layout XML.
// Drawing coordinates are deliberately not kept: the new app uses its own layout.
// Usage: node ledmap.mjs <rgb-keyboard.xml> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';

const [src, out] = process.argv.slice(2);
const xml = readFileSync(src, 'utf8');
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const keys = [...xml.matchAll(/<key\s+([^>]*?)\/>/g)].map((m) => {
  const a = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map(([, k, v]) => [k, unescape(v)]));
  const [row, col] = a.row_col.split('#').map(Number);
  return { name: a.name, hid: parseInt(a.code, 16), keyIndex: Number(a.key_index), ledIndex: Number(a.light_index), row, col, fnLayerDisable: a.fnlayer_disable === '1' };
});
writeFileSync(out, JSON.stringify({ source: 'layouts/rgb-keyboard.xml (official EA75MAX driver)', count: keys.length, keys }, null, 2));
console.log(`${keys.length} keys; key_index==light_index for all: ${keys.every((k) => k.keyIndex === k.ledIndex)}; LED index range ${Math.min(...keys.map((k) => k.ledIndex))}..${Math.max(...keys.map((k) => k.ledIndex))}`);
console.log('| Row | Col | Key | HID usage | LED index (dec / hex) |');
console.log('|---|---|---|---|---|');
for (const k of keys) console.log(`| ${k.row} | ${k.col} | \`${k.name.replace(/\|/g, '\\|')}\` | 0x${k.hid.toString(16).toUpperCase().padStart(2, '0')} | ${k.ledIndex} / 0x${k.ledIndex.toString(16).toUpperCase().padStart(2, '0')} |`);
