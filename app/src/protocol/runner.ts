// Runs validated transactions over any HidLink, one at a time, with the official pacing (35 ms between packets).
import { DEFAULT_DELAY_MS, Op, PACKET_LEN } from './constants.ts';
import { validate } from './guard.ts';
import type { Transaction, TxResult } from './transaction.ts';

/** The minimum a device link has to provide. Report ID 0 is handled by the implementation. */
export interface HidLink {
  sendFeature(data: Uint8Array): Promise<void>; // 64 bytes
  receiveFeature(): Promise<Uint8Array>; // 64 bytes
  writePage?(data: Uint8Array): Promise<void>; // 4096 bytes, screen interface
  readPageAck?(timeoutMs: number): Promise<Uint8Array | null>;
}

export interface RunnerOptions {
  delayMs?: number;
  /** Abort a transaction when a command's read-back does not acknowledge it. */
  strictAck?: boolean;
  log?: (line: string) => void;
  onProgress?: (done: number, total: number) => void;
  /** Waits between packets. Defaults to setTimeout, which Windows rounds up to its ~15.6 ms timer tick. */
  sleep?: (ms: number) => Promise<void>;
}

const timeoutSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const commitPacket = () => { const p = new Uint8Array(PACKET_LEN); p[0] = 0x04; p[1] = Op.Commit; return p; };
export const hexBytes = (b: Uint8Array, n = 16) => Array.from(b.subarray(0, n), (v) => v.toString(16).padStart(2, '0')).join(' ');

export class AckError extends Error {
  constructor(msg: string) { super(msg); this.name = 'AckError'; }
}

export class Runner {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly link: HidLink;
  private readonly opts: Required<Pick<RunnerOptions, 'delayMs' | 'strictAck'>> & RunnerOptions;

  constructor(link: HidLink, opts: RunnerOptions = {}) {
    this.link = link;
    this.opts = { delayMs: DEFAULT_DELAY_MS, strictAck: true, ...opts };
  }

  /** Validates, then queues. Throws BlockedCommandError before anything is sent if the guard refuses. */
  run(tx: Transaction, call: { onProgress?: (done: number, total: number) => void } = {}): Promise<TxResult> {
    validate(tx);
    const next = this.queue.then(() => this.exec(tx, call.onProgress ?? this.opts.onProgress));
    this.queue = next.catch(() => undefined);
    return next;
  }

  async runAll(txs: Transaction[]): Promise<TxResult[]> {
    txs.forEach(validate);
    const out: TxResult[] = [];
    for (const tx of txs) out.push(await this.run(tx));
    return out;
  }

  private async exec(tx: Transaction, onProgress?: (done: number, total: number) => void): Promise<TxResult> {
    const { delayMs, strictAck, log } = this.opts;
    const sleep = this.opts.sleep ?? timeoutSleep;
    const res: TxResult = { name: tx.name, acks: [], warnings: [] };
    const total = tx.steps.length;
    log?.(`→ ${tx.name}`);
    let begun = false;
    let skipTable = false;
    let dataSum = 0; // the commit reply carries LE16 sum of the data bytes received (seen on the device)
    try {
      for (const [i, s] of tx.steps.entries()) {
        if (s.kind === 'wait') {
          await sleep(s.ms);
        } else if (s.kind === 'cmd' || s.kind === 'data') {
          const pace = s.pace ?? delayMs;
          await sleep(pace);
          await this.link.sendFeature(s.bytes);
          if (s.kind === 'data') for (const v of s.bytes) dataSum += v;
          if (s.ack) {
            await sleep(pace);
            const r = await this.link.receiveFeature();
            res.acks.push(r);
            if (s.kind === 'cmd' && s.bytes[1] === Op.Commit && r[3] === 0x01) {
              const got = r[4] | (r[5] << 8);
              if (got !== 0 && got !== (dataSum & 0xffff)) {
                throw new AckError(`${tx.name}: keyboard checksum 0x${got.toString(16)} != sent 0x${(dataSum & 0xffff).toString(16)}`);
              }
              res.checksum = got;
            }
            if (s.kind === 'cmd') {
              const ok = r[0] === 0x04 && r[1] === s.bytes[1] && r[3] === 0x01;
              if (ok && (s.bytes[1] === Op.Begin || s.bytes[1] === Op.MacroBegin)) begun = true;
              if (!ok) {
                const msg = `${tx.name}: no ack for 04 ${s.bytes[1].toString(16)} (got ${hexBytes(r, 8)})`;
                if (s.bytes[1] === Op.ReadPerKey) skipTable = true;
                // A read has no begin, and its closing commit is answered with status 0 (seen on the device).
                else if (strictAck && s.bytes[1] !== Op.Apply && tx.op !== Op.ReadPerKey) throw new AckError(msg);
                res.warnings.push(msg);
              }
            }
          }
        } else if (s.kind === 'page') {
          if (!this.link.writePage) throw new Error('Screen interface not available (needs the USB cable)');
          await this.link.writePage(s.bytes);
          // The keyboard answers each page once it is written to flash, about 145 ms later; the official app waits up
          // to 300 ms for that answer before the next page (CAPTURE + sister project).
          (res.pageAcks ??= []).push((await this.link.readPageAck?.(300)) ?? null);
        } else if (s.kind === 'readTable') {
          if (!skipTable) res.table = await this.readTable(s.max);
        }
        onProgress?.(i + 1, total);
      }
    } catch (e) {
      // Close an opened transaction so the keyboard is not left waiting for data.
      if (begun) {
        try { await sleep(delayMs); await this.link.sendFeature(commitPacket()); } catch { /* best effort */ }
      }
      throw e;
    }
    if (res.warnings.length) res.warnings.forEach((w) => log?.(`  ! ${w}`));
    return res;
  }

  /** After 04 F5 (sent with ack): echo[3] == 1 means data follows; skip repeated echoes; at most `max` packets. */
  private async readTable(max: number): Promise<Uint8Array> {
    const out = new Uint8Array(max * PACKET_LEN);
    let got = 0;
    const sleep = this.opts.sleep ?? timeoutSleep;
    for (let reads = 0; got < max && reads < max + 3; reads++) {
      await sleep(3);
      const r = await this.link.receiveFeature();
      if (r[0] === 0x04 && r[1] === Op.ReadPerKey) continue;
      out.set(r.subarray(0, PACKET_LEN), got * PACKET_LEN);
      got++;
    }
    return out.subarray(0, got * PACKET_LEN);
  }
}
