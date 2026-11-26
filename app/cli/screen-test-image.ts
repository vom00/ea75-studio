// Writes the two screen test frames (cli/screen-test-frames.ts) as an animated GIF to import in the official app.
// Run: node cli/screen-test-image.ts [out.gif]   (default ../analysis/captures/screen-test.gif)
import { writeFileSync } from 'node:fs';
import gifenc from 'gifenc';
import { DELAYS, H, PALETTE, W, testIndices } from './screen-test-frames.ts';

const out = process.argv[2] ?? '../analysis/captures/screen-test.gif';
const gif = gifenc.GIFEncoder();
const palette = PALETTE.map((c) => [...c]);
for (const f of [0, 1] as const) gif.writeFrame(testIndices(f), W, H, { palette, delay: DELAYS[f], repeat: 0 });
gif.finish();
writeFileSync(out, gif.bytes());
console.log(`wrote ${out}: ${W} x ${H}, 2 frames, ${DELAYS.join(' / ')} ms`);
