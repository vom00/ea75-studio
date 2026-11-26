// EA75 Studio's local bridge: serves the built app and relays a few OpenRGB requests from it.
//   node bridge/server.ts [--port 5176] [--openrgb-port 6742] [--app <dir> | --no-app]
//
// The browser cannot open a TCP socket, so the app reaches OpenRGB's SDK server through this process. It listens on
// 127.0.0.1 only, answers only Host headers naming that address, and answers /api requests only from the app's own
// pages (Origin check; POSTs must be JSON, so another site's page cannot send one without a preflight it will fail).
// It changes a device only when the app asks it to show colours, remembers what each device showed before, and puts
// that back on "Give back", on Ctrl+C, and when it is stopped. For the keyboard to follow a device it only reads.
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEVICE_TYPES, Refused, deviceKey, excludedReason, restoreNeedsColors, takeSnapshot } from './codec.ts';
import type { Controller, RGB, Snapshot } from './codec.ts';
import { OpenRGB } from './openrgb.ts';

export interface BridgeOptions {
  port: number;
  host?: string;
  openrgbPort: number;
  appDir: string | null;
  /** Extra page origins allowed to call /api (the bridge's own origin is always allowed). */
  origins?: string[];
  log?: (line: string) => void;
}

export interface DeviceView {
  key: string;
  index: number;
  name: string;
  vendor: string;
  type: string;
  location: string;
  leds: number;
  zones: { name: string; leds: number }[];
  mode: string;
  excluded: string | null;
  changed: boolean;
  /** Something in OpenRGB (an effect, a plugin) keeps changing this device's colours. */
  repainted: boolean;
}

const DEV_ORIGINS = ['http://localhost:5175', 'http://127.0.0.1:5175'];
const MAX_BODY = 2 * 1024 * 1024;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export function createBridge(o: BridgeOptions) {
  const host = o.host ?? '127.0.0.1';
  let link: OpenRGB | null = null;
  let controllers: Controller[] = [];
  let listedGen = -1;
  const snaps = new Map<string, { name: string; snap: Snapshot }>();
  let lastError: string | null = null;
  const events: { at: number; text: string }[] = [];
  const note = (text: string) => {
    events.push({ at: Date.now(), text });
    if (events.length > 200) events.shift();
    o.log?.(text);
  };

  const live = () => {
    if (!link?.connected) throw new HttpError(409, 'Not connected to OpenRGB.');
    return link;
  };

  /** Requests that arrive while a connect is under way wait for that one, so only one connection is ever opened. */
  let connecting: Promise<void> | null = null;
  function connect(): Promise<void> {
    return (connecting ??= openLink().finally(() => { connecting = null; }));
  }

  async function openLink() {
    if (link?.connected) return;
    const l = new OpenRGB();
    l.onListChanged = () => note('OpenRGB says its device list changed.');
    l.onClose = (why) => { if (link === l) { link = null; controllers = []; following = null; note(`Disconnected: ${why}.`); } };
    try {
      await l.connect(o.openrgbPort);
    } catch (e) {
      lastError = `Could not reach OpenRGB on port ${o.openrgbPort}: ${(e as Error).message}. Is its SDK server started?`;
      throw new HttpError(502, lastError);
    }
    link = l;
    lastError = null;
    note(`Connected to OpenRGB (server protocol ${l.serverVersion}, using ${l.version}; version reply ${l.byteOrder?.raw ?? 'none'}).`);
    await refresh(true);
  }

  /**
   * Devices whose colours changed between two reads with nothing from the bridge in between: an effect or plugin in
   * OpenRGB keeps repainting them, so colours shown from here would be painted over.
   */
  let repainted = new Set<string>();

  /** Re-reads the list. `watch` reads it twice, 250 ms apart, to see which devices something else keeps repainting. */
  async function refresh(watch = false) {
    const l = live();
    controllers = await l.list();
    listedGen = l.listGeneration;
    if (!watch) return;
    const first = new Map(controllers.map((c) => [deviceKey(c), JSON.stringify(c.colors)]));
    await new Promise((r) => setTimeout(r, 250));
    controllers = await l.list();
    listedGen = l.listGeneration;
    const moving = controllers.filter((c) => first.has(deviceKey(c)) && first.get(deviceKey(c)) !== JSON.stringify(c.colors));
    repainted = new Set(moving.map(deviceKey));
    if (moving.length) note(`Something in OpenRGB keeps repainting ${moving.map((c) => c.name).join(', ')}.`);
  }

  function view(c: Controller, index: number): DeviceView {
    const key = deviceKey(c);
    return {
      key, index, name: c.name, vendor: c.vendor, type: DEVICE_TYPES[c.type] ?? 'Device', location: c.location,
      leds: c.leds.length, zones: c.zones.map((z) => ({ name: z.name, leds: z.ledsCount })),
      mode: c.modes[c.activeMode]?.name ?? '', excluded: excludedReason(c), changed: snaps.has(key),
      repainted: repainted.has(key),
    };
  }

  async function devices(force: boolean) {
    const l = live();
    if (force || listedGen !== l.listGeneration) await refresh(force);
    return controllers.map(view);
  }

  const indexOf = (key: string) => controllers.findIndex((c) => deviceKey(c) === key);

  async function push(items: { key: string; colors: RGB[] }[]) {
    const l = live();
    if (listedGen !== l.listGeneration) await refresh();
    const results: { key: string; ok: boolean; error?: string }[] = [];
    for (const it of items) {
      const i = indexOf(it.key);
      const c = controllers[i];
      if (!c) { results.push({ key: it.key, ok: false, error: 'OpenRGB no longer lists this device.' }); continue; }
      const why = excludedReason(c);
      if (why) { results.push({ key: it.key, ok: false, error: why }); continue; }
      if (c.leds.length === 0 || it.colors.length !== c.leds.length) {
        results.push({ key: it.key, ok: false, error: `${c.name} has ${c.leds.length} LEDs; got ${it.colors.length} colours.` });
        continue;
      }
      if (!snaps.has(it.key)) {
        const fresh = await l.controller(i);
        if (deviceKey(fresh) !== it.key) { results.push({ key: it.key, ok: false, error: 'OpenRGB changed its device list; try again.' }); continue; }
        snaps.set(it.key, { name: c.name, snap: takeSnapshot(fresh, l.version) });
        note(`Remembered ${c.name}: mode "${fresh.modes[fresh.activeMode]?.name}", ${fresh.colors.length} colours.`);
      }
      await l.show(i, it.colors);
      note(`Showed ${it.colors.length} colours on ${c.name}.`);
      results.push({ key: it.key, ok: true });
    }
    if (results.some((x) => x.ok)) await refresh();
    return results;
  }

  /** The device the app last read colours from, so the log says once when the keyboard starts following it. */
  let following: string | null = null;

  /** One device's colours right now, for the keyboard to follow. A read (packet 1) only: nothing on the device changes. */
  async function colors(key: string) {
    const l = live();
    if (listedGen !== l.listGeneration) await refresh();
    const i = indexOf(key);
    if (i < 0) throw new HttpError(404, 'OpenRGB no longer lists this device.');
    const why = excludedReason(controllers[i]);
    if (why) throw new HttpError(403, why);
    const c = await l.controller(i);
    if (deviceKey(c) !== key) { await refresh(); throw new HttpError(409, 'OpenRGB changed its device list; try again.'); }
    if (following !== key) { following = key; note(`Reading ${c.name}'s colours for the keyboard to follow.`); }
    return { key, name: c.name, colors: c.colors, zones: c.zones.map((z) => ({ name: z.name, leds: z.ledsCount })), at: Date.now() };
  }

  async function giveBack(keys?: string[]) {
    const l = live();
    await refresh();
    const results: { key: string; name: string; ok: boolean; verified?: boolean; error?: string }[] = [];
    for (const [key, { name, snap }] of snaps) {
      if (keys && !keys.includes(key)) continue;
      const i = indexOf(key);
      if (i < 0) { results.push({ key, name, ok: false, error: 'OpenRGB no longer lists this device; kept for later.' }); continue; }
      await l.restore(i, snap);
      const now = await l.controller(i);
      const m = now.modes[now.activeMode];
      const verified = now.activeMode === snap.activeMode && !!m && JSON.stringify(m) === JSON.stringify(snap.mode)
        && (!restoreNeedsColors(snap) || JSON.stringify(now.colors) === JSON.stringify(snap.colors));
      snaps.delete(key);
      note(`Gave back ${name}: mode "${snap.mode.name}"${restoreNeedsColors(snap) ? ' and its colours' : ''}${verified ? ', read back the same' : ', read back different'}.`);
      results.push({ key, name, ok: true, verified });
    }
    controllers = await l.list();
    listedGen = l.listGeneration;
    return results;
  }

  function status() {
    return {
      bridge: 'ea75-studio-bridge',
      version: 1,
      openrgb: {
        port: o.openrgbPort,
        connected: !!link?.connected,
        protocol: link?.version ?? null,
        serverProtocol: link?.serverVersion ?? null,
        byteOrder: link?.byteOrder ?? null,
      },
      changed: [...snaps.entries()].map(([key, s]) => ({ key, name: s.name, since: s.snap.takenAt })),
      error: lastError,
      events: events.slice(-40),
      app: !!o.appDir,
    };
  }

  // ---- HTTP ----

  let port = o.port;
  const allowedHosts = () => new Set([`${host}:${port}`, `localhost:${port}`]);
  const allowedOrigins = () => new Set([...(o.origins ?? DEV_ORIGINS), `http://${host}:${port}`, `http://localhost:${port}`]);

  const send = (res: http.ServerResponse, status: number, body: unknown) => {
    const text = JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(text);
  };

  const readJson = (req: http.IncomingMessage) => new Promise<unknown>((resolve, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) { reject(new HttpError(415, 'Send JSON.')); return; }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Too large.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (size === 0) { resolve({}); return; }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new HttpError(400, 'Not valid JSON.')); }
    });
    req.on('error', reject);
  });

  function parseItems(body: unknown): { key: string; colors: RGB[] }[] {
    const items = (body as { items?: unknown })?.items;
    if (!Array.isArray(items) || items.length > 64) throw new HttpError(400, 'Expected { items: [{ key, colors }] }.');
    return items.map((it) => {
      const key = (it as { key?: unknown })?.key;
      const colors = (it as { colors?: unknown })?.colors;
      if (typeof key !== 'string' || !Array.isArray(colors)) throw new HttpError(400, 'Each item needs a key and colours.');
      for (const c of colors) {
        if (!Array.isArray(c) || c.length !== 3 || !c.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) throw new HttpError(400, 'Colours are [r, g, b] with 0–255 values.');
      }
      return { key, colors: colors as RGB[] };
    });
  }

  async function api(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
    const origin = req.headers.origin;
    if (origin !== undefined) {
      if (!allowedOrigins().has(origin)) { send(res, 403, { error: 'This page may not use the bridge.' }); return; }
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600' });
      res.end();
      return;
    }
    const route = `${req.method} ${url.pathname}`;
    switch (route) {
      case 'GET /api/status': send(res, 200, status()); return;
      case 'POST /api/openrgb/connect': await readJson(req); await connect(); send(res, 200, { status: status(), devices: await devices(false) }); return;
      case 'POST /api/openrgb/disconnect': await readJson(req); link?.close(); link = null; controllers = []; following = null; note('Disconnected from OpenRGB.'); send(res, 200, { status: status() }); return;
      case 'GET /api/openrgb/colors': {
        const key = url.searchParams.get('key');
        if (!key) throw new HttpError(400, 'Which device? Add ?key=.');
        send(res, 200, await colors(key));
        return;
      }
      case 'GET /api/openrgb/devices': send(res, 200, { devices: await devices(url.searchParams.get('refresh') === '1') }); return;
      case 'POST /api/openrgb/show': send(res, 200, { results: await push(parseItems(await readJson(req))), status: status() }); return;
      case 'POST /api/openrgb/give-back': {
        const keys = (await readJson(req) as { keys?: unknown })?.keys;
        if (keys !== undefined && !(Array.isArray(keys) && keys.every((k) => typeof k === 'string'))) throw new HttpError(400, 'keys is a list of device keys.');
        send(res, 200, { results: await giveBack(keys as string[] | undefined), status: status() });
        return;
      }
      default: send(res, 404, { error: 'No such request.' });
    }
  }

  async function file(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
    if (!o.appDir || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404).end(); return; }
    const root = path.resolve(o.appDir);
    let rel: string;
    try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end(); return; }
    let p = path.resolve(root, `.${rel}`);
    if (p !== root && !p.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    let st = await stat(p).catch(() => null);
    if (st?.isDirectory()) { p = path.join(p, 'index.html'); st = await stat(p).catch(() => null); }
    if (!st && !path.extname(rel)) { p = path.join(root, 'index.html'); st = await stat(p).catch(() => null); }
    if (!st?.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
    if (path.basename(p) === 'index.html') {
      // Tells the app the bridge served it: then it offers install and keeps an offline copy (src/lib/appShell.ts).
      const html = Buffer.from((await readFile(p, 'utf8')).replace(/<html\b/i, '<html data-served-by="ea75-bridge"'), 'utf8');
      res.writeHead(200, { 'content-type': MIME['.html'], 'content-length': html.length, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : html);
      return;
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(p).toLowerCase()] ?? 'application/octet-stream',
      'content-length': st.size,
      'cache-control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(p).pipe(res);
  }

  const server = http.createServer((req, res) => {
    if (!allowedHosts().has(req.headers.host ?? '')) { res.writeHead(421, { 'content-type': 'text/plain' }).end('Wrong host'); return; }
    const url = new URL(req.url ?? '/', `http://${host}:${port}`);
    const handler = url.pathname.startsWith('/api/') ? api : file;
    handler(req, res, url).catch((e: unknown) => {
      const status = e instanceof HttpError ? e.status : e instanceof Refused ? 403 : 500;
      if (!(e instanceof HttpError)) note(`Error: ${(e as Error).message}`);
      if (!res.headersSent) send(res, status, { error: (e as Error).message });
      else res.end();
    });
  });

  return {
    server,
    listen: () => new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(o.port, host, () => {
        port = (server.address() as { port: number }).port;
        resolve(port);
      });
    }),
    /** Gives back every device it changed, then closes everything. */
    async stop() {
      if (snaps.size && link?.connected) await giveBack().catch((e: Error) => note(`Could not give everything back: ${e.message}`));
      link?.close();
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    },
    status,
  };
}

// ---- Run directly ----

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
  const here = path.dirname(fileURLToPath(import.meta.url));
  const defaultApp = path.join(here, '..', 'app', 'dist');
  const appDir = process.argv.includes('--no-app') ? null : (arg('--app') ?? defaultApp);
  const appOk = appDir ? await stat(path.join(appDir, 'index.html')).then(() => true, () => false) : false;
  const b = createBridge({
    port: Number(arg('--port') ?? 5176),
    openrgbPort: Number(arg('--openrgb-port') ?? 6742),
    appDir: appOk ? appDir : null,
    log: (l) => console.log(`${new Date().toLocaleTimeString()}  ${l}`),
  });
  const port = await b.listen();
  console.log(`EA75 Studio bridge on http://127.0.0.1:${port}`);
  console.log(appOk ? `  app: ${appDir}` : `  app: not served (run "npm run build" in app/ first, or use the dev server)`);
  console.log(`  OpenRGB: 127.0.0.1:${b.status().openrgb.port}, connected only when the app asks`);
  console.log('  Ctrl+C gives back any device colours it changed, then stops.');
  let stopping = false;
  const stop = async () => {
    if (stopping) process.exit(1);
    stopping = true;
    await b.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
