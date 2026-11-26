// The send guard: blocked features and anything off the allowlist must be refused before a byte is sent.
import { describe, expect, it } from 'vitest';
import { BLOCKED_FUNCTIONS, Op, PACKET_LEN } from '../src/protocol/constants.ts';
import { BlockedCommandError, refuse, validate } from '../src/protocol/guard.ts';
import { header, lightingPacket, lightingTx } from '../src/protocol/packets.ts';
import { Runner } from '../src/protocol/runner.ts';
import type { Transaction } from '../src/protocol/transaction.ts';

const ok = lightingTx({ mode: 1, color: { r: 1, g: 2, b: 3 }, rainbow: false, brightness: 5, speed: 3, direction: 0 });

describe('guard', () => {
  it('lets a normal lighting write through', () => {
    expect(() => validate(ok)).not.toThrow();
  });

  it('refuses every blocked feature by id', () => {
    for (const b of BLOCKED_FUNCTIONS) expect(() => refuse(b.id)).toThrow(BlockedCommandError);
  });

  it('refuses names that look like firmware, bootloader or reset operations', () => {
    for (const name of ['Firmware update', 'Enter bootloader', 'DFU', 'IAP jump', 'Flash write', 'Factory reset', 'Reset keyboard', 'Upgrade']) {
      expect(() => validate({ ...ok, name })).toThrow(BlockedCommandError);
    }
  });

  it('refuses an opcode that is not on the allowlist', () => {
    const bad: Transaction = { name: 'x', op: 0x05, steps: [{ kind: 'cmd', bytes: header(0x05), ack: true }] };
    expect(() => validate(bad)).toThrow(/allowlisted|not/);
    // an allowlisted tx op with a foreign command inside
    const sneaky: Transaction = { ...ok, steps: [ok.steps[0], { kind: 'cmd', bytes: header(0x7f), ack: true }] };
    expect(() => validate(sneaky)).toThrow(BlockedCommandError);
  });

  it('refuses side-light modes and unknown modes', () => {
    for (const mode of [0x20, 0x25, 0x29, 0x30, 0x7f]) {
      const p = lightingPacket({ mode: 1, color: { r: 0, g: 0, b: 0 }, rainbow: false, brightness: 1, speed: 1, direction: 0 });
      p[0] = mode;
      const tx: Transaction = { ...ok, steps: ok.steps.map((s) => (s.kind === 'data' ? { ...s, bytes: p } : s)) };
      expect(() => validate(tx)).toThrow(BlockedCommandError);
    }
  });

  it('refuses data counts that do not match the header', () => {
    const extra: Transaction = { ...ok, steps: [...ok.steps.slice(0, 3), { kind: 'data', bytes: new Uint8Array(PACKET_LEN), ack: true }, ...ok.steps.slice(3)] };
    expect(() => validate(extra)).toThrow();
    const short: Transaction = { ...ok, steps: ok.steps.filter((s) => s.kind !== 'data') };
    expect(() => validate(short)).toThrow();
  });

  it('refuses malformed command packets', () => {
    const p = header(Op.Begin);
    p[0] = 0x05;
    expect(() => validate({ ...ok, steps: [{ kind: 'cmd', bytes: p, ack: true }, ...ok.steps.slice(1)] })).toThrow();
    expect(() => validate({ ...ok, steps: [{ kind: 'cmd', bytes: new Uint8Array(10), ack: true }, ...ok.steps.slice(1)] })).toThrow();
  });

  it('the runner never touches the link when the guard refuses', async () => {
    let calls = 0;
    const r = new Runner({ async sendFeature() { calls++; }, async receiveFeature() { calls++; return new Uint8Array(64); } }, { delayMs: 0 });
    expect(() => r.run({ ...ok, name: 'factory reset' })).toThrow(BlockedCommandError);
    expect(calls).toBe(0);
  });
});
