// The bridge end to end against the fake OpenRGB server: HTTP checks, what is sent, and that "Give back" restores.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createBridge } from '../server.ts';
import { device, startFake } from '../fake.ts';
import type { Controller } from '../codec.ts';

const ALLOWED_TO_SEND = new Set([0, 1, 40, 50, 1050, 1100, 1101]);

const DEVICES = (): Controller[] => [
  device('Strip', { leds: 5, active: 0 }), // per-LED mode, so its colours come back too
  device('Mouse', { leds: 2, active: 2 }), // a hardware effect
  device('EA75', { leds: 80, type: 5, location: 'HID: \\\\?\\HID#VID_0C45&PID_800A&MI_02' }),
];

function call(port: number, method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; json: any; text: string }>((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port, method, path: p,
      headers: { host: `127.0.0.1:${port}`, ...(data ? { 'content-type': 'application/json' } : {}), ...headers },
    }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => {
        let json: any = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, json, text });
      });
    });
    req.on('error', reject);
    req.end(data);
  });
}

async function setup(version = 4, appDir: string | null = null) {
  const fake = await startFake({ version, devices: DEVICES() });
  const bridge = createBridge({ port: 0, openrgbPort: fake.port, appDir });
  const port = await bridge.listen();
  return { fake, bridge, port, done: async () => { await bridge.stop(); await fake.close(); } };
}

test('connect: negotiates the version, checks byte order, lists devices, leaves the EA75 out', async () => {
  for (const version of [0, 3, 4, 5]) {
    const t = await setup(version);
    const r = await call(t.port, 'POST', '/api/openrgb/connect', {});
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.status.openrgb.protocol, Math.min(version, 5));
    if (version > 0) assert.equal(r.json.status.openrgb.byteOrder.littleEndian, version);
    assert.equal(t.fake.state.clientName, 'EA75 Studio');
    const names = r.json.devices.map((d: any) => d.name);
    assert.deepEqual(names, ['Strip', 'Mouse', 'EA75']);
    assert.equal(r.json.devices[0].vendor, version >= 1 ? 'Test vendor' : '');
    assert.ok(r.json.devices[2].excluded);
    assert.equal(r.json.devices[0].excluded, null);
    assert.ok(t.fake.state.received.every((p) => [0, 1, 40, 50].includes(p.id)), 'listing sends only read packets');
    await t.done();
  }
});

test('connect: two requests at once open one connection', async () => {
  const t = await setup(4);
  const [a, b] = await Promise.all([
    call(t.port, 'POST', '/api/openrgb/connect', {}),
    call(t.port, 'POST', '/api/openrgb/connect', {}),
  ]);
  assert.equal(a.status, 200, a.text);
  assert.equal(b.status, 200, b.text);
  assert.equal(t.fake.state.received.filter((p) => p.id === 50).length, 1, 'one client name, so one connection');
  await t.done();
});

test('show, then give back: modes and per-LED colours return, and only allowed packets were sent', async () => {
  const t = await setup(4);
  const { json } = await call(t.port, 'POST', '/api/openrgb/connect', {});
  const [strip, mouse, ea75] = json.devices;
  const before = structuredClone(t.fake.state.devices);

  const red = Array.from({ length: 5 }, () => [255, 0, 0]);
  const r1 = await call(t.port, 'POST', '/api/openrgb/show', {
    items: [
      { key: strip.key, colors: red },
      { key: mouse.key, colors: [[0, 0, 255], [0, 0, 255]] },
      { key: ea75.key, colors: Array.from({ length: 80 }, () => [1, 1, 1]) },
      { key: strip.key, colors: [[1, 2, 3]] },
    ],
  });
  assert.equal(r1.status, 200, r1.text);
  assert.deepEqual(r1.json.results.map((x: any) => x.ok), [true, true, false, false]);
  assert.match(r1.json.results[2].error, /EA75/);
  assert.match(r1.json.results[3].error, /5 LEDs/);
  assert.equal(t.fake.state.devices[0].modes[t.fake.state.devices[0].activeMode].name, 'Direct');
  assert.deepEqual(t.fake.state.devices[0].colors, red);
  assert.equal(t.fake.state.devices[1].activeMode, 0, 'the mouse was switched to Direct');
  assert.deepEqual(t.fake.state.devices[2], before[2], 'the EA75 was not touched');
  assert.ok(!t.fake.state.received.some((p) => p.dev === 2 && p.id >= 1000), 'nothing was sent to the EA75');
  assert.equal(r1.json.status.changed.length, 2);

  // A second show must not overwrite what was remembered.
  await call(t.port, 'POST', '/api/openrgb/show', { items: [{ key: strip.key, colors: Array.from({ length: 5 }, () => [0, 255, 0]) }] });

  const r2 = await call(t.port, 'POST', '/api/openrgb/give-back', {});
  assert.equal(r2.status, 200, r2.text);
  assert.deepEqual(r2.json.results.map((x: any) => [x.name, x.ok, x.verified]), [['Strip', true, true], ['Mouse', true, true]]);
  assert.deepEqual(t.fake.state.devices, before, 'every device is back to what it showed before');
  assert.equal(r2.json.status.changed.length, 0);

  const ids = new Set(t.fake.state.received.map((p) => p.id));
  for (const id of ids) assert.ok(ALLOWED_TO_SEND.has(id), `sent packet ${id}`);
  assert.ok(!ids.has(1102), 'SaveMode never sent');
  const mouseRestore = t.fake.state.received.filter((p) => p.dev === 1 && p.id === 1101).length;
  const mouseLedsAfterRestore = t.fake.state.received.findLastIndex((p) => p.dev === 1 && p.id === 1050) < t.fake.state.received.findLastIndex((p) => p.dev === 1 && p.id === 1101);
  assert.equal(mouseRestore, 1);
  assert.ok(mouseLedsAfterRestore, 'a hardware effect gets its mode back without an LED update after it');
  await t.done();
});

test('give back finds a device by name and location after OpenRGB reorders its list', async () => {
  const t = await setup(4);
  const { json } = await call(t.port, 'POST', '/api/openrgb/connect', {});
  const before = structuredClone(t.fake.state.devices);
  await call(t.port, 'POST', '/api/openrgb/show', { items: [{ key: json.devices[0].key, colors: Array.from({ length: 5 }, () => [9, 9, 9]) }] });
  const changed = structuredClone(t.fake.state.devices);
  t.fake.replaceDevices([changed[1], changed[2], changed[0]]);
  await new Promise((r) => setTimeout(r, 50));
  const r = await call(t.port, 'POST', '/api/openrgb/give-back', {});
  assert.deepEqual(r.json.results.map((x: any) => [x.name, x.verified]), [['Strip', true]]);
  assert.deepEqual(t.fake.state.devices[2], before[0]);
  assert.ok(t.fake.state.received.some((p) => p.dev === 2 && p.id === 1101), 'restored at its new index');
  await t.done();
});

test('stopping the bridge gives everything back', async () => {
  const t = await setup(5);
  const { json } = await call(t.port, 'POST', '/api/openrgb/connect', {});
  const before = structuredClone(t.fake.state.devices);
  await call(t.port, 'POST', '/api/openrgb/show', { items: [{ key: json.devices[1].key, colors: [[5, 5, 5], [6, 6, 6]] }] });
  assert.notDeepEqual(t.fake.state.devices, before);
  await t.bridge.stop();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(t.fake.state.devices, before);
  await t.fake.close();
});

test('HTTP: loopback host only, the app\'s origins only, JSON posts only', async () => {
  const t = await setup(4);
  assert.equal((await call(t.port, 'GET', '/api/status', undefined, { host: 'evil.example:80' })).status, 421);
  assert.equal((await call(t.port, 'GET', '/api/status', undefined, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call(t.port, 'POST', '/api/openrgb/connect', {}, { origin: 'https://evil.example' })).status, 403);
  const form = await call(t.port, 'POST', '/api/openrgb/connect', undefined, { 'content-type': 'text/plain' });
  assert.equal(form.status, 415);
  const pre = await call(t.port, 'OPTIONS', '/api/openrgb/show', undefined, { origin: 'http://localhost:5175', 'access-control-request-method': 'POST' });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers['access-control-allow-origin'], 'http://localhost:5175');
  const ok = await call(t.port, 'GET', '/api/status', undefined, { origin: `http://127.0.0.1:${t.port}` });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.openrgb.connected, false);
  assert.equal((await call(t.port, 'GET', '/api/openrgb/devices')).status, 409);
  assert.equal(t.fake.state.received.length, 0, 'nothing reached OpenRGB');
  await t.done();
});

test('an unreachable OpenRGB is a clear error', async () => {
  const fake = await startFake({ version: 4, devices: [] });
  const port = fake.port;
  await fake.close();
  const b = createBridge({ port: 0, openrgbPort: port, appDir: null });
  const p = await b.listen();
  const r = await call(p, 'POST', '/api/openrgb/connect', {});
  assert.equal(r.status, 502);
  assert.match(r.json.error, /SDK server/);
  await b.stop();
});

test('serves the built app: files, page fallback, no way out of the folder', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ea75-bridge-'));
  const app = path.join(dir, 'dist');
  await mkdir(path.join(app, 'assets'), { recursive: true });
  await writeFile(path.join(app, 'index.html'), '<!doctype html><title>EA75</title>');
  await writeFile(path.join(app, 'page.html'), '<!doctype html><html lang="en"><title>x</title></html>');
  await writeFile(path.join(app, 'assets', 'a-123.js'), 'console.log(1)');
  await writeFile(path.join(dir, 'secret.txt'), 'no');
  const t = await setup(4, app);
  const idx = await call(t.port, 'GET', '/');
  assert.equal(idx.status, 200);
  assert.match(idx.headers['content-type'] ?? '', /text\/html/);
  assert.equal(idx.headers['cache-control'], 'no-cache');
  const js = await call(t.port, 'GET', '/assets/a-123.js');
  assert.match(js.headers['content-type'] ?? '', /javascript/);
  assert.match(js.headers['cache-control'] ?? '', /immutable/);
  assert.equal(idx.text, '<!doctype html><title>EA75</title>', 'no <html> tag, so nothing to mark');
  assert.equal((await call(t.port, 'GET', '/settings')).text, '<!doctype html><title>EA75</title>');
  assert.equal((await call(t.port, 'GET', '/missing.js')).status, 404);
  assert.doesNotMatch((await call(t.port, 'GET', '/page.html')).text, /served-by/, 'only index.html is marked');
  await writeFile(path.join(app, 'index.html'), '<!doctype html><html lang="en"><title>EA75</title></html>');
  const marked = await call(t.port, 'GET', '/');
  assert.match(marked.text, /<html data-served-by="ea75-bridge" lang="en">/);
  assert.equal(Number(marked.headers['content-length']), Buffer.byteLength(marked.text));
  for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/assets/..%2f..%2fsecret.txt']) {
    const r = await call(t.port, 'GET', p);
    assert.notEqual(r.text, 'no', p);
  }
  await t.done();
});

test("a device that something else keeps repainting is flagged (like OpenRGB's Effects plugin)", async () => {
  const fake = await startFake({ version: 4, devices: DEVICES(), animate: [1] });
  const bridge = createBridge({ port: 0, openrgbPort: fake.port, appDir: null });
  const port = await bridge.listen();
  const r = await call(port, 'POST', '/api/openrgb/connect', {});
  assert.deepEqual(r.json.devices.map((d: any) => [d.name, d.repainted]), [['Strip', false], ['Mouse', true], ['EA75', false]]);
  assert.match(r.json.status.events.map((e: any) => e.text).join(' '), /keeps repainting Mouse/);
  await bridge.stop();
  await fake.close();
});

test('colors: reads one device for the keyboard to follow, sends only reads, refuses the EA75 and unknown keys', async () => {
  const t = await setup(4);
  const { json } = await call(t.port, 'POST', '/api/openrgb/connect', {});
  const [strip, , ea75] = json.devices;
  const sentBefore = t.fake.state.received.length;

  const r = await call(t.port, 'GET', `/api/openrgb/colors?key=${encodeURIComponent(strip.key)}`);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.name, 'Strip');
  assert.deepEqual(r.json.colors, t.fake.state.devices[0].colors);
  assert.deepEqual(r.json.zones, [{ name: 'Strip', leds: 5 }]);

  // A change in OpenRGB shows up on the next read.
  t.fake.state.devices[0].colors = Array.from({ length: 5 }, () => [9, 8, 7]);
  const r2 = await call(t.port, 'GET', `/api/openrgb/colors?key=${encodeURIComponent(strip.key)}`);
  assert.deepEqual(r2.json.colors[0], [9, 8, 7]);

  assert.equal((await call(t.port, 'GET', `/api/openrgb/colors?key=${encodeURIComponent(ea75.key)}`)).status, 403);
  assert.equal((await call(t.port, 'GET', '/api/openrgb/colors?key=nope')).status, 404);
  assert.equal((await call(t.port, 'GET', '/api/openrgb/colors')).status, 400);

  const sent = t.fake.state.received.slice(sentBefore).map((p) => p.id);
  assert.ok(sent.length > 0 && sent.every((id) => id === 1 || id === 0), `only reads: ${sent}`);
  const log = (await call(t.port, 'GET', '/api/status')).json.events.map((e: any) => e.text);
  assert.equal(log.filter((x: string) => x.startsWith('Reading Strip')).length, 1, 'logged once, not per read');
  await t.done();
});
