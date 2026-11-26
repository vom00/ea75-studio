import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCKED, CLIENT_PROTOCOL, PKT, Reader, Refused, SENDABLE, Writer, excludedReason, packet, readController, readHeader,
  readMode, restoreModePacket, takeSnapshot, updateLeds, writeMode,
} from '../codec.ts';
import type { Snapshot } from '../codec.ts';
import { device, encodeController, mode } from '../fake.ts';

test('header: ORGB, then device, packet id and body size, little-endian', () => {
  const p = updateLeds(3, [[1, 2, 3]]);
  assert.equal(p.toString('latin1', 0, 4), 'ORGB');
  assert.equal(p.readUInt32LE(4), 3);
  assert.equal(p.readUInt32LE(8), 1050);
  assert.equal(p.readUInt32LE(12), p.length - 16);
  assert.deepEqual(readHeader(p), { dev: 3, id: 1050, size: p.length - 16 });
  assert.equal(readHeader(p.subarray(0, 15)), null);
  assert.throws(() => readHeader(Buffer.from('XXXX000000000000000000')), /bad magic/);
});

test('UpdateLEDs: data_size counts itself, then a u16 count, then r, g, b, 0 per LED', () => {
  const body = updateLeds(0, [[255, 0, 0], [0, 128, 255]]).subarray(16);
  assert.equal(body.readUInt32LE(0), 4 + 2 + 8);
  assert.equal(body.length, 14);
  assert.equal(body.readUInt16LE(4), 2);
  assert.deepEqual([...body.subarray(6)], [255, 0, 0, 0, 0, 128, 255, 0]);
});

test('bad colours are refused before anything is built', () => {
  assert.throws(() => updateLeds(0, [[256, 0, 0]]), RangeError);
  assert.throws(() => updateLeds(0, [[1.5, 0, 0]]), RangeError);
  assert.throws(() => updateLeds(0, [[0, 0] as unknown as [number, number, number]]), RangeError);
});

test('every blocked packet id is refused in code, and so is anything not on the list', () => {
  const blocked = BLOCKED.flatMap((b) => b.ids);
  assert.ok(blocked.includes(1102), 'SaveMode is on the blocked list');
  for (const id of blocked) {
    assert.ok(!SENDABLE.has(id), `${id} must not be sendable`);
    assert.throws(() => packet(0, id), Refused, `packet ${id}`);
  }
  for (let id = 0; id <= 1200; id++) {
    if (SENDABLE.has(id)) continue;
    assert.throws(() => packet(0, id), Refused, `packet ${id}`);
  }
  assert.deepEqual([...SENDABLE].sort((a, b) => a - b), [0, 1, 40, 50, 1050, 1100]);
});

test('UpdateMode is built only from a snapshot the codec took itself', () => {
  assert.throws(() => packet(0, PKT.UPDATE_MODE), Refused);
  const forged = { key: 'x', version: 4, activeMode: 0, mode: mode('Direct', 1), colors: [], takenAt: 0 } as Snapshot;
  assert.throws(() => restoreModePacket(forged, 0), Refused);
  const s = takeSnapshot(device('Strip', { active: 2 }), 4);
  const p = restoreModePacket(s, 7);
  assert.equal(p.readUInt32LE(4), 7);
  assert.equal(p.readUInt32LE(8), PKT.UPDATE_MODE);
  const r = new Reader(p.subarray(16));
  assert.equal(r.u32(), p.length - 16);
  assert.equal(r.i32(), 2);
  assert.deepEqual(readMode(r, 4), s.mode);
  assert.equal(r.o, p.length - 16);
  assert.ok(Object.isFrozen(s), 'a snapshot cannot be edited after it is taken');
});

test('controller data reads back exactly, at every protocol version 0-5', () => {
  const c = device('Board', {
    leds: 6,
    zones: [
      { name: 'Header', type: 1, ledsMin: 0, ledsMax: 60, ledsCount: 4, matrix: null, segments: [{ name: 'Seg', type: 1, start: 0, count: 2 }], flags: 3 },
      { name: 'Grid', type: 2, ledsMin: 2, ledsMax: 2, ledsCount: 2, matrix: { height: 1, width: 2 }, segments: [], flags: 0 },
    ],
  });
  c.ledDisplayNames = ['A', 'B'];
  c.flags = 5;
  for (let v = 0; v <= CLIENT_PROTOCOL; v++) {
    const got = readController(encodeController(c, v), v);
    assert.equal(got.name, c.name);
    assert.equal(got.vendor, v >= 1 ? c.vendor : '');
    assert.equal(got.location, c.location);
    assert.equal(got.activeMode, c.activeMode);
    assert.deepEqual(got.colors, c.colors);
    assert.deepEqual(got.leds, c.leds);
    assert.equal(got.modes.length, 3);
    assert.equal(got.modes[1].brightnessMax, 0);
    assert.deepEqual(got.zones[0].segments, v >= 4 ? c.zones[0].segments : []);
    assert.equal(got.zones[0].flags, v >= 5 ? 3 : 0);
    assert.deepEqual(got.zones[1].matrix, { height: 1, width: 2 });
    assert.deepEqual(got.ledDisplayNames, v >= 5 ? ['A', 'B'] : []);
    assert.equal(got.flags, v >= 5 ? 5 : 0);
  }
});

test('short or padded controller data is an error, not a guess', () => {
  const body = encodeController(device('X'), 4);
  assert.throws(() => readController(body.subarray(0, body.length - 1), 4), RangeError);
  const padded = Buffer.concat([body, Buffer.alloc(2)]);
  padded.writeUInt32LE(padded.length, 0);
  assert.throws(() => readController(padded, 4), /left over/);
  assert.throws(() => readController(body, 6), /newer/);
});

test('mode data round trip keeps brightness only from protocol 3', () => {
  const m = mode('Breathing', 2, { speedMin: 1, speedMax: 9, speed: 4, brightnessMin: 0, brightnessMax: 100, brightness: 60, colorsMin: 1, colorsMax: 2, colors: [[1, 2, 3]] });
  for (const v of [0, 2, 3, 5]) {
    const w = new Writer();
    writeMode(w, m, v);
    const back = readMode(new Reader(w.done()), v);
    assert.equal(back.brightness, v >= 3 ? 60 : 0);
    assert.deepEqual(back.colors, [[1, 2, 3]]);
    assert.equal(back.speed, 4);
  }
});

test('the EA75 (USB 0C45:800A) is always left out', () => {
  assert.ok(excludedReason({ name: 'Keyboard', location: 'HID: \\\\?\\HID#VID_0C45&PID_800A&MI_02#7&abc' }));
  assert.ok(excludedReason({ name: 'AULA EA75 Max', location: 'HID: x' }));
  assert.equal(excludedReason({ name: 'Mouse', location: 'HID: \\\\?\\HID#VID_046D&PID_C08B' }), null);
});
