import { describe, expect, it } from 'vitest';
import { getState, isDirty, markApplied, replaceDoc, stableJson } from '../src/lib/store.ts';
import type { Doc } from '../src/lib/store.ts';

describe('stableJson / isDirty', () => {
  it('ignores key order, at every level', () => {
    expect(stableJson({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: 2 } })).toBe(stableJson({ a: { c: 2, d: [1, { x: 1, y: 2 }] }, b: 1 }));
    expect(stableJson({ a: 1 })).not.toBe(stableJson({ a: 2 }));
  });
  it('a key erased and painted back the same is not a change', () => {
    markApplied('perKey', { brightness: 5, colors: { 1: '#ff0000', 2: '#00ff00' } });
    const repainted = { brightness: 5, colors: { 2: '#00ff00' } as Record<string, string> };
    repainted.colors[1] = '#ff0000';
    expect(isDirty(getState().lib, 'perKey', repainted)).toBe(false);
    expect(isDirty(getState().lib, 'perKey', { brightness: 4, colors: repainted.colors })).toBe(true);
  });
});

describe('replaceDoc', () => {
  it('fills in fields an older saved document lacks', () => {
    const old = { version: 1, music: { mode: 'amplitude' }, options: { sleep: 3 } } as unknown as Doc;
    replaceDoc(old);
    const d = getState().doc;
    expect(d.music.mode).toBe('amplitude');
    expect(d.music.fps).toBe(15);
    expect(d.music.gradient.length).toBe(2);
    expect(d.options.sleep).toBe(3);
    expect(d.options.response).toBe(2);
    expect(d.lighting.mode).toBe(3);
  });
});
