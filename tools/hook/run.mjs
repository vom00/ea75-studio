// Spawns the official app under the passive Frida agent and appends every hooked call to a JSONL log.
// Usage: node run.mjs <out.jsonl> [stop.flag]
// Stops (detaches, leaving the app running) when the app exits or the flag file appears.
import frida from 'frida';
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const APP = 'C:\\Program Files (x86)\\EA75MAX\\DeviceDriver.exe';
const out = process.argv[2];
const flag = process.argv[3];
if (!out) { console.error('usage: node run.mjs <out.jsonl> [stop.flag]'); process.exit(2); }

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, 'agent.js'), 'utf8');
const log = (o) => appendFileSync(out, JSON.stringify(o) + '\n');

const device = await frida.getLocalDevice();
const pid = await device.spawn([APP], { cwd: dirname(APP) });
const session = await device.attach(pid);
let done = false;
const finish = (why) => { if (done) return; done = true; log({ ev: 'end', why, t: Date.now() }); console.log('end:', why); setTimeout(() => process.exit(0), 200); };
session.detached.connect((reason) => finish('detached:' + reason));
const script = await session.createScript(source);
script.message.connect((msg) => {
  if (msg.type === 'send') log(msg.payload);
  else log({ ev: 'agent-error', msg: msg.description || String(msg.stack || ''), t: Date.now() });
});
await script.load();
await device.resume(pid);
log({ ev: 'spawned', pid, t: Date.now() });
console.log('spawned pid', pid, '-> logging to', out);

if (flag) {
  const timer = setInterval(async () => {
    if (!existsSync(flag)) return;
    clearInterval(timer);
    try { await session.detach(); } catch {}
    finish('flag');
  }, 250);
}
