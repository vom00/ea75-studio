// OpenRGB SDK packets, written from OpenRGB's published SDK documentation (Documentation/OpenRGBSDK.md) and the type
// definitions in RGBController/RGBControllerInterface.h. No OpenRGB code is used.
//
// Byte order: the documentation does not say. Numbers are read and written little-endian, which the bridge checks on
// every connection against the server's protocol-version reply (see openrgb.ts). Colours are OpenRGB's RGBColor, an
// unsigned int with red in the low byte (ToRGBColor in RGBControllerInterface.h), so on the wire: r, g, b, 0.
//
// Safety: packet() builds only the packets on SENDABLE and throws Refused for anything else, SaveMode and the
// profile, plugin, settings and zone-resize packets included. UpdateMode is not on SENDABLE either: only
// restoreModePacket() builds it, and only from a snapshot this file took of the device, to put that device back.

export type RGB = [number, number, number];

export const PKT = {
  REQUEST_CONTROLLER_COUNT: 0,
  REQUEST_CONTROLLER_DATA: 1,
  REQUEST_PROTOCOL_VERSION: 40,
  SET_CLIENT_NAME: 50,
  DEVICE_LIST_UPDATED: 100,
  UPDATE_LEDS: 1050,
  SET_CUSTOM_MODE: 1100,
  UPDATE_MODE: 1101,
} as const;

/** The highest protocol version this bridge reads. 6 is unreleased and switches to unique device IDs. */
export const CLIENT_PROTOCOL = 5;

/** The packets packet() will build. */
export const SENDABLE: ReadonlySet<number> = new Set([
  PKT.REQUEST_CONTROLLER_COUNT,
  PKT.REQUEST_CONTROLLER_DATA,
  PKT.REQUEST_PROTOCOL_VERSION,
  PKT.SET_CLIENT_NAME,
  PKT.UPDATE_LEDS,
  PKT.SET_CUSTOM_MODE,
]);

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** Every client packet in the SDK documentation that the bridge never sends, with the reason. */
export const BLOCKED: readonly { ids: readonly number[]; name: string; why: string }[] = [
  { ids: [1102], name: 'RGBCONTROLLER_SAVEMODE', why: "writes a mode into the device's own memory" },
  { ids: [1103], name: 'RGBCONTROLLER_UPDATEZONEMODE', why: 'not needed (protocol 6, unreleased)' },
  { ids: range(1000, 1005), name: 'RGBCONTROLLER_RESIZEZONE … SETHIDDEN', why: "changes a device's zones, segments or configuration" },
  { ids: [1130, 1131], name: 'RGBCONTROLLER_SETDEVICESPECIFIC(ZONE)CONFIGURATION', why: "changes a device's configuration" },
  { ids: [1051, 1052], name: 'RGBCONTROLLER_UPDATEZONELEDS / UPDATESINGLELED', why: 'not needed: the bridge sets whole devices' },
  { ids: [1150], name: 'RGBCONTROLLER_SIGNALUPDATE', why: 'not needed (protocol 6, unreleased)' },
  { ids: [140], name: 'REQUEST_RESCAN_DEVICES', why: 'makes OpenRGB run device detection again' },
  { ids: range(150, 161), name: 'PROFILEMANAGER_*', why: 'saves, loads, deletes or changes OpenRGB profiles' },
  { ids: [200, 201], name: 'PLUGINMANAGER_*', why: 'talks to OpenRGB plugins' },
  { ids: range(250, 254), name: 'SETTINGSMANAGER_*', why: "reads or writes OpenRGB's settings" },
  { ids: range(300, 304), name: 'LOGMANAGER_*', why: "changes OpenRGB's log" },
  { ids: [52, ...range(120, 124)], name: 'SET_CLIENT_FLAGS, GET_*_INFO, GET_*SERIAL_PORTS', why: 'not needed (protocol 6, unreleased)' },
];

export class Refused extends Error {
  readonly packetId: number;
  constructor(packetId: number, why = 'not on the bridge\'s list of packets it may send') {
    super(`OpenRGB packet ${packetId} refused: ${why}`);
    this.packetId = packetId;
  }
}

export const HEADER = 16;
const EMPTY = Buffer.alloc(0);

function frame(dev: number, id: number, body: Buffer): Buffer {
  const b = Buffer.alloc(HEADER + body.length);
  b.write('ORGB', 0, 'latin1');
  b.writeUInt32LE(dev >>> 0, 4);
  b.writeUInt32LE(id, 8);
  b.writeUInt32LE(body.length, 12);
  body.copy(b, HEADER);
  return b;
}

/** Builds a packet on SENDABLE; anything else throws Refused. */
export function packet(dev: number, id: number, body: Buffer = EMPTY): Buffer {
  if (!SENDABLE.has(id)) throw new Refused(id);
  return frame(dev, id, body);
}

export interface Header { dev: number; id: number; size: number }

/** Reads a header at the start of b, or null if fewer than 16 bytes have arrived. Throws on a wrong magic value. */
export function readHeader(b: Buffer): Header | null {
  if (b.length < HEADER) return null;
  if (b.toString('latin1', 0, 4) !== 'ORGB') throw new Error('not an OpenRGB SDK packet (bad magic)');
  return { dev: b.readUInt32LE(4), id: b.readUInt32LE(8), size: b.readUInt32LE(12) };
}

const u32 = (v: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; };

export const versionRequest = () => packet(0, PKT.REQUEST_PROTOCOL_VERSION, u32(CLIENT_PROTOCOL));
export const clientName = (name: string) => packet(0, PKT.SET_CLIENT_NAME, Buffer.from(`${name}\0`, 'utf8'));
export const countRequest = () => packet(0, PKT.REQUEST_CONTROLLER_COUNT);
export const controllerRequest = (dev: number, version: number) =>
  packet(dev, PKT.REQUEST_CONTROLLER_DATA, version >= 1 ? u32(version) : EMPTY);
export const setCustomMode = (dev: number) => packet(dev, PKT.SET_CUSTOM_MODE);

function checkColors(colors: readonly RGB[]) {
  if (colors.length > 0xffff) throw new RangeError('too many colours for one packet');
  for (const c of colors) {
    if (!Array.isArray(c) || c.length !== 3 || !c.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) {
      throw new RangeError(`bad colour ${JSON.stringify(c)}`);
    }
  }
}

/** UpdateLEDs: data_size (counts itself), u16 count, then r, g, b, 0 per LED. */
export function updateLeds(dev: number, colors: readonly RGB[]): Buffer {
  checkColors(colors);
  const w = new Writer();
  w.u32(4 + 2 + 4 * colors.length);
  w.u16(colors.length);
  w.colors(colors);
  return packet(dev, PKT.UPDATE_LEDS, w.done());
}

// ---- Reading ----

export class Reader {
  b: Buffer;
  o: number;
  constructor(b: Buffer, o = 0) { this.b = b; this.o = o; }
  need(n: number) { if (n < 0 || this.o + n > this.b.length) throw new RangeError(`OpenRGB data ends early (need ${n} at ${this.o} of ${this.b.length})`); }
  u16() { this.need(2); const v = this.b.readUInt16LE(this.o); this.o += 2; return v; }
  u32() { this.need(4); const v = this.b.readUInt32LE(this.o); this.o += 4; return v; }
  i32() { this.need(4); const v = this.b.readInt32LE(this.o); this.o += 4; return v; }
  /** u16 length (counting the NUL), then the characters. */
  str() { const n = this.u16(); this.need(n); const s = this.b.toString('utf8', this.o, this.o + n).replace(/\0+$/, ''); this.o += n; return s; }
  color(): RGB { this.need(4); const o = this.o; this.o += 4; return [this.b[o], this.b[o + 1], this.b[o + 2]]; }
  colors(n: number): RGB[] { return Array.from({ length: n }, () => this.color()); }
  skip(n: number) { this.need(n); this.o += n; }
}

export interface Mode {
  name: string;
  value: number;
  flags: number;
  speedMin: number;
  speedMax: number;
  brightnessMin: number;
  brightnessMax: number;
  colorsMin: number;
  colorsMax: number;
  speed: number;
  brightness: number;
  direction: number;
  colorMode: number;
  colors: RGB[];
}

/** MODE_COLORS_PER_LED in RGBControllerInterface.h: the mode shows the device's per-LED colours. */
export const MODE_COLORS_PER_LED = 1;

export interface Zone { name: string; type: number; ledsMin: number; ledsMax: number; ledsCount: number; matrix: { height: number; width: number } | null; segments: { name: string; type: number; start: number; count: number }[]; flags: number }

export interface Controller {
  type: number;
  name: string;
  vendor: string;
  description: string;
  version: string;
  serial: string;
  location: string;
  activeMode: number;
  modes: Mode[];
  zones: Zone[];
  leds: { name: string; value: number }[];
  colors: RGB[];
  ledDisplayNames: string[];
  flags: number;
}

export function readMode(r: Reader, v: number): Mode {
  const name = r.str();
  const value = v < 6 ? r.i32() : 0;
  const flags = r.u32();
  const speedMin = r.u32();
  const speedMax = r.u32();
  const brightnessMin = v >= 3 ? r.u32() : 0;
  const brightnessMax = v >= 3 ? r.u32() : 0;
  const colorsMin = r.u32();
  const colorsMax = r.u32();
  const speed = r.u32();
  const brightness = v >= 3 ? r.u32() : 0;
  const direction = r.u32();
  const colorMode = r.u32();
  const colors = r.colors(r.u16());
  return { name, value, flags, speedMin, speedMax, brightnessMin, brightnessMax, colorsMin, colorsMax, speed, brightness, direction, colorMode, colors };
}

function readZone(r: Reader, v: number): Zone {
  const name = r.str();
  const type = r.i32();
  const ledsMin = r.u32();
  const ledsMax = r.u32();
  const ledsCount = r.u32();
  const matrixLen = r.u16();
  let matrix: Zone['matrix'] = null;
  if (matrixLen > 0) {
    const start = r.o;
    matrix = { height: r.u32(), width: r.u32() };
    r.o = start;
    r.skip(matrixLen);
  }
  const segments: Zone['segments'] = [];
  if (v >= 4) {
    const n = r.u16();
    for (let i = 0; i < n; i++) segments.push({ name: r.str(), type: r.i32(), start: r.u32(), count: r.u32() });
  }
  const flags = v >= 5 ? r.u32() : 0;
  return { name, type, ledsMin, ledsMax, ledsCount, matrix, segments, flags };
}

/** The body of a REQUEST_CONTROLLER_DATA reply, read at protocol version v (the one sent in the request). */
export function readController(body: Buffer, v: number): Controller {
  if (v > CLIENT_PROTOCOL) throw new RangeError(`protocol ${v} is newer than this bridge reads`);
  const r = new Reader(body);
  const size = r.u32();
  if (size !== body.length) throw new RangeError(`controller data says ${size} bytes, packet has ${body.length}`);
  const type = r.i32();
  const name = r.str();
  const vendor = v >= 1 ? r.str() : '';
  const description = r.str();
  const version = r.str();
  const serial = r.str();
  const location = r.str();
  const modeCount = r.u16();
  const activeMode = r.i32();
  const modes = Array.from({ length: modeCount }, () => readMode(r, v));
  const zones = Array.from({ length: r.u16() }, () => readZone(r, v));
  const leds = Array.from({ length: r.u16() }, () => ({ name: r.str(), value: v < 6 ? r.u32() : 0 }));
  const colors = r.colors(r.u16());
  const ledDisplayNames = v >= 5 ? Array.from({ length: r.u16() }, () => r.str()) : [];
  const flags = v >= 5 ? r.u32() : 0;
  if (r.o !== body.length) throw new RangeError(`controller data has ${body.length - r.o} bytes left over`);
  return { type, name, vendor, description, version, serial, location, activeMode, modes, zones, leds, colors, ledDisplayNames, flags };
}

// ---- Writing ----

export class Writer {
  parts: Buffer[] = [];
  u16(v: number) { const b = Buffer.alloc(2); b.writeUInt16LE(v); this.parts.push(b); }
  u32(v: number) { this.parts.push(u32(v)); }
  i32(v: number) { const b = Buffer.alloc(4); b.writeInt32LE(v); this.parts.push(b); }
  str(s: string) { const b = Buffer.from(`${s}\0`, 'utf8'); this.u16(b.length); this.parts.push(b); }
  colors(cs: readonly RGB[]) { const b = Buffer.alloc(4 * cs.length); cs.forEach((c, i) => { b[4 * i] = c[0]; b[4 * i + 1] = c[1]; b[4 * i + 2] = c[2]; }); this.parts.push(b); }
  done() { return Buffer.concat(this.parts); }
}

export function writeMode(w: Writer, m: Mode, v: number) {
  w.str(m.name);
  if (v < 6) w.i32(m.value);
  w.u32(m.flags);
  w.u32(m.speedMin);
  w.u32(m.speedMax);
  if (v >= 3) { w.u32(m.brightnessMin); w.u32(m.brightnessMax); }
  w.u32(m.colorsMin);
  w.u32(m.colorsMax);
  w.u32(m.speed);
  if (v >= 3) w.u32(m.brightness);
  w.u32(m.direction);
  w.u32(m.colorMode);
  w.u16(m.colors.length);
  w.colors(m.colors);
}

// ---- Snapshots and putting a device back ----

/** What a device showed before the bridge first changed it. */
export interface Snapshot {
  readonly key: string;
  readonly version: number;
  readonly activeMode: number;
  readonly mode: Mode;
  readonly colors: readonly RGB[];
  readonly takenAt: number;
}

const taken = new WeakSet<object>();

/** Identifies a device across list changes (indices can shift when OpenRGB's list changes). */
export const deviceKey = (c: Pick<Controller, 'name' | 'location' | 'serial'>) => `${c.name}\u001f${c.location}\u001f${c.serial}`;

export function takeSnapshot(c: Controller, version: number): Snapshot {
  const mode = c.modes[c.activeMode];
  if (!mode) throw new RangeError(`${c.name}: active mode ${c.activeMode} is not in its mode list`);
  const s: Snapshot = Object.freeze({
    key: deviceKey(c),
    version,
    activeMode: c.activeMode,
    mode: structuredClone(mode),
    colors: Object.freeze(c.colors.map((x) => [...x] as RGB)),
    takenAt: Date.now(),
  });
  taken.add(s);
  return s;
}

/** UpdateMode with the mode and settings read from the device before the bridge changed it. */
export function restoreModePacket(s: Snapshot, dev: number): Buffer {
  if (!taken.has(s)) throw new Refused(PKT.UPDATE_MODE, 'UpdateMode is sent only to put back a mode the bridge read from the device');
  const w = new Writer();
  w.i32(s.activeMode);
  writeMode(w, s.mode, s.version);
  const rest = w.done();
  return frame(dev, PKT.UPDATE_MODE, Buffer.concat([u32(4 + rest.length), rest]));
}

/** Whether the colours have to be sent again after the mode, to show what the device showed before. */
export const restoreNeedsColors = (s: Snapshot) => s.mode.colorMode === MODE_COLORS_PER_LED;

// ---- Names for the app ----

/** device_type in RGBControllerInterface.h (current OpenRGB; older releases may lack the later entries). */
export const DEVICE_TYPES = [
  'Motherboard', 'Memory', 'Graphics card', 'Cooler', 'LED strip', 'Keyboard', 'Mouse', 'Mouse mat', 'Headset',
  'Headset stand', 'Gamepad', 'Light', 'Speaker', 'Virtual', 'Storage', 'Case', 'Microphone', 'Accessory', 'Keypad',
  'Laptop', 'Monitor',
];

/** The EA75 Max (USB 0C45:800A) goes through EA75 Studio's own checked protocol, never through OpenRGB. */
export function excludedReason(c: Pick<Controller, 'name' | 'location'>): string | null {
  const loc = c.location.toLowerCase();
  if ((loc.includes('0c45') && loc.includes('800a')) || /ea75/i.test(c.name)) {
    return 'This is your EA75. EA75 Studio drives it itself, so it is left out here.';
  }
  return null;
}
