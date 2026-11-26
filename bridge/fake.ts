// A fake OpenRGB SDK server for the tests and for trying the app without OpenRGB, built from the same documented
// format. It records every packet it receives, so the tests can check what the bridge sent.
//   node bridge/fake.ts [port]      (default 6799; serves three made-up devices and a stand-in EA75)
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEADER, PKT, Reader, Writer, readHeader, readMode, writeMode } from './codec.ts';
import type { Controller, Mode, RGB, Zone } from './codec.ts';

export function encodeZone(w: Writer, z: Zone, v: number) {
  w.str(z.name);
  w.i32(z.type);
  w.u32(z.ledsMin);
  w.u32(z.ledsMax);
  w.u32(z.ledsCount);
  if (z.matrix) {
    const cells = z.matrix.height * z.matrix.width;
    w.u16(8 + 4 * cells);
    w.u32(z.matrix.height);
    w.u32(z.matrix.width);
    for (let i = 0; i < cells; i++) w.u32(i);
  } else w.u16(0);
  if (v >= 4) {
    w.u16(z.segments.length);
    for (const s of z.segments) { w.str(s.name); w.i32(s.type); w.u32(s.start); w.u32(s.count); }
  }
  if (v >= 5) w.u32(z.flags);
}

/** The body of a REQUEST_CONTROLLER_DATA reply at protocol v (data_size first, counting itself). */
export function encodeController(c: Controller, v: number): Buffer {
  const w = new Writer();
  w.i32(c.type);
  w.str(c.name);
  if (v >= 1) w.str(c.vendor);
  w.str(c.description);
  w.str(c.version);
  w.str(c.serial);
  w.str(c.location);
  w.u16(c.modes.length);
  w.i32(c.activeMode);
  for (const m of c.modes) writeMode(w, m, v);
  w.u16(c.zones.length);
  for (const z of c.zones) encodeZone(w, z, v);
  w.u16(c.leds.length);
  for (const l of c.leds) { w.str(l.name); if (v < 6) w.u32(l.value); }
  w.u16(c.colors.length);
  w.colors(c.colors);
  if (v >= 5) {
    w.u16(c.ledDisplayNames.length);
    for (const n of c.ledDisplayNames) w.str(n);
    w.u32(c.flags);
  }
  const data = w.done();
  const size = Buffer.alloc(4);
  size.writeUInt32LE(4 + data.length);
  return Buffer.concat([size, data]);
}

export const mode = (name: string, colorMode: number, extra: Partial<Mode> = {}): Mode => ({
  name, value: 0, flags: 0, speedMin: 0, speedMax: 0, brightnessMin: 0, brightnessMax: 0, colorsMin: 0, colorsMax: 0,
  speed: 0, brightness: 0, direction: 0, colorMode, colors: [], ...extra,
});

export function device(name: string, opts: { type?: number; location?: string; leds?: number; modes?: Mode[]; active?: number; colors?: RGB[]; zones?: Zone[] } = {}): Controller {
  const n = opts.leds ?? 4;
  return {
    type: opts.type ?? 4, name, vendor: 'Test vendor', description: `${name} (fake)`, version: '1.0', serial: `SN-${name}`,
    location: opts.location ?? `HID: fake/${name}`, activeMode: opts.active ?? 0,
    modes: opts.modes ?? [mode('Direct', 1), mode('Static', 2, { colorsMin: 1, colorsMax: 1, colors: [[255, 0, 0]] }), mode('Rainbow', 0, { speedMin: 1, speedMax: 5, speed: 3 })],
    zones: opts.zones ?? [{ name: 'Strip', type: 1, ledsMin: n, ledsMax: n, ledsCount: n, matrix: null, segments: [], flags: 0 }],
    leds: Array.from({ length: n }, (_, i) => ({ name: `LED ${i + 1}`, value: i })),
    colors: opts.colors ?? Array.from({ length: n }, (_, i): RGB => [i * 10, 20, 30]),
    ledDisplayNames: [], flags: 0,
  };
}

export interface Received { dev: number; id: number; body: Buffer }

export async function startFake(opts: { port?: number; version: number; devices: Controller[]; animate?: number[] }) {
  const state = { devices: structuredClone(opts.devices), received: [] as Received[], clientName: '' };
  const sockets = new Set<net.Socket>();
  const frame = (dev: number, id: number, body: Buffer) => {
    const h = Buffer.alloc(HEADER);
    h.write('ORGB', 0, 'latin1');
    h.writeUInt32LE(dev, 4);
    h.writeUInt32LE(id, 8);
    h.writeUInt32LE(body.length, 12);
    return Buffer.concat([h, body]);
  };
  const u32 = (v: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };

  const handle = (s: net.Socket, dev: number, id: number, body: Buffer) => {
    state.received.push({ dev, id, body });
    const d = state.devices[dev];
    switch (id) {
      case PKT.REQUEST_PROTOCOL_VERSION: if (opts.version > 0) s.write(frame(0, id, u32(opts.version))); break;
      case PKT.SET_CLIENT_NAME: state.clientName = body.toString('utf8').replace(/\0+$/, ''); break;
      case PKT.REQUEST_CONTROLLER_COUNT: s.write(frame(0, id, u32(state.devices.length))); break;
      case PKT.REQUEST_CONTROLLER_DATA: {
        const v = body.length >= 4 ? body.readUInt32LE(0) : 0;
        if (d) s.write(frame(dev, id, encodeController(d, Math.min(v, opts.version))));
        break;
      }
      case PKT.SET_CUSTOM_MODE: {
        if (!d) break;
        const i = ['direct', 'custom', 'static'].map((n) => d.modes.findIndex((m) => m.name.toLowerCase() === n)).find((x) => x >= 0);
        if (i !== undefined) d.activeMode = i;
        break;
      }
      case PKT.UPDATE_LEDS: {
        if (!d) break;
        const r = new Reader(body);
        r.u32();
        d.colors = r.colors(r.u16());
        break;
      }
      case PKT.UPDATE_MODE: {
        if (!d) break;
        const r = new Reader(body);
        r.u32();
        const idx = r.i32();
        d.modes[idx] = readMode(r, opts.version);
        d.activeMode = idx;
        break;
      }
      default: break; // recorded; the tests check that nothing else was ever sent
    }
  };

  const server = net.createServer((s) => {
    sockets.add(s);
    let buf: Buffer = Buffer.alloc(0);
    s.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        const h = readHeader(buf);
        if (!h || buf.length < HEADER + h.size) return;
        const body = Buffer.from(buf.subarray(HEADER, HEADER + h.size));
        buf = buf.subarray(HEADER + h.size);
        handle(s, h.dev, h.id, body);
      }
    });
    s.on('close', () => sockets.delete(s));
    s.on('error', () => {});
  });
  // Like OpenRGB's Effects plugin: repaints these devices about 30 times a second.
  let tick = 0;
  const timer = opts.animate?.length ? setInterval(() => {
    tick++;
    for (const i of opts.animate ?? []) {
      const d = state.devices[i];
      if (d) d.colors = d.colors.map((_, j): RGB => [(tick * 8 + j * 20) % 256, 64, 128]);
    }
  }, 33) : null;
  await new Promise<void>((r) => server.listen(opts.port ?? 0, '127.0.0.1', () => r()));
  return {
    state,
    port: (server.address() as net.AddressInfo).port,
    /** Changes the list as OpenRGB would after a rescan, and tells connected clients. */
    replaceDevices(devices: Controller[]) {
      state.devices = structuredClone(devices);
      for (const s of sockets) s.write(frame(0, PKT.DEVICE_LIST_UPDATED, Buffer.alloc(0)));
    },
    close: () => new Promise<void>((r) => { if (timer) clearInterval(timer); for (const s of sockets) s.destroy(); server.close(() => r()); }),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? 6799);
  const f = await startFake({
    port,
    version: 4,
    animate: [4],
    devices: [
      device('Desk strip', { leds: 30, type: 4 }),
      device('Mouse', { leds: 3, type: 6, active: 2 }),
      device('Case fans', { leds: 24, type: 15, active: 1 }),
      device('EA75 stand-in', { leds: 80, type: 5, location: 'HID: \\\\?\\HID#VID_0C45&PID_800A&MI_02' }),
      device('Dock (repainted by an effect)', { leds: 2, type: 17 }),
    ],
  });
  console.log(`Fake OpenRGB SDK server (protocol 4) on 127.0.0.1:${f.port}`);
}
