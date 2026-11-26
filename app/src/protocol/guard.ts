// The send guard. Runs on every transaction before the transport touches the device. It enforces:
//  - only allowlisted opcodes (constants.ts TX_OPS + framing) in command headers,
//  - data/page counts that match the header,
//  - lighting modes 0-19 or 0x80 only (side-light 0x20-0x29 and anything else refused),
//  - the BLOCKED list (firmware, bootloader/DFU, resets) can never be requested.
import { BLOCKED_FUNCTIONS, CMD_PREFIX, FRAMING_OPS, LIGHT, Op, PACKET_LEN, PAGE_LEN, PER_KEY_MODE, TX_OPS } from './constants.ts';
import type { BlockedId } from './constants.ts';
import type { Transaction } from './transaction.ts';

export class BlockedCommandError extends Error {
  readonly blocked: string;
  constructor(blocked: string, detail: string) {
    super(`Refused (${blocked}): ${detail}`);
    this.name = 'BlockedCommandError';
    this.blocked = blocked;
  }
}

/** Always throws. Call sites for blocked features (firmware update, resets, bootloader) route here. */
export function refuse(id: BlockedId): never {
  const b = BLOCKED_FUNCTIONS.find((f) => f.id === id);
  throw new BlockedCommandError(id, b ? `${b.name}. ${b.why}` : 'blocked');
}

const BLOCKED_WORDS = /firmware|bootloader|\bdfu\b|\biap\b|flash|factory|reset|upgrade/i;

export function validate(tx: Transaction): void {
  if (BLOCKED_WORDS.test(tx.name)) throw new BlockedCommandError('blocked-name', `transaction "${tx.name}"`);
  if (!TX_OPS.has(tx.op)) throw new BlockedCommandError('unknown-opcode', `transaction op 0x${hex(tx.op)} is not allowlisted`);

  let expectData = 0;
  let expectPages = 0;
  let sawHeader = false;
  for (const [i, s] of tx.steps.entries()) {
    if (s.kind === 'cmd') {
      if (s.bytes.length !== PACKET_LEN) throw bad(tx, i, 'command packet must be 64 bytes');
      if (expectData > 0 || expectPages > 0) throw bad(tx, i, 'command sent before all announced data');
      if (s.bytes[0] !== CMD_PREFIX) throw bad(tx, i, 'command packet must start with 04');
      const op = s.bytes[1];
      const beginOk = op === Op.MacroBegin ? tx.op === Op.MacroData : true;
      if (!(FRAMING_OPS.has(op) || op === tx.op || (op === Op.MacroBegin && beginOk))) {
        throw new BlockedCommandError('unknown-opcode', `step ${i}: opcode 0x${hex(op)} in "${tx.name}"`);
      }
      if (op === tx.op) {
        sawHeader = true;
        const count = s.bytes[8] | (s.bytes[9] << 8);
        if (tx.op === Op.LcdUpload) expectPages = count;
        // A read's count is the packets the keyboard sends back (CAPTURE: 04 F5 .. 09); it must match the table read.
        else if (tx.op === Op.ReadPerKey) {
          const table = tx.steps[i + 1];
          if (table?.kind !== 'readTable' || table.max !== count) throw bad(tx, i, 'read count must match the table read after it');
        } else expectData = count;
      }
    } else if (s.kind === 'data') {
      if (s.bytes.length !== PACKET_LEN) throw bad(tx, i, 'data packet must be 64 bytes');
      if (expectData <= 0) throw bad(tx, i, 'data packet without a header announcing it');
      if (tx.op === Op.Lighting) checkLightingData(s.bytes, tx, i);
      expectData--;
    } else if (s.kind === 'page') {
      if (tx.op !== Op.LcdUpload) throw bad(tx, i, 'pages are only allowed in an LCD upload');
      if (s.bytes.length !== PAGE_LEN) throw bad(tx, i, 'page must be 4096 bytes');
      if (expectPages <= 0) throw bad(tx, i, 'page without a header announcing it');
      expectPages--;
    } else if (s.kind === 'readTable') {
      if (tx.op !== Op.ReadPerKey) throw bad(tx, i, 'table reads only follow 04 F5');
    }
  }
  if (!sawHeader) throw bad(tx, -1, 'no header for the transaction op');
  if (expectData !== 0 || expectPages !== 0) throw bad(tx, -1, 'fewer data packets than announced');
}

function checkLightingData(b: Uint8Array, tx: Transaction, i: number): void {
  const mode = b[LIGHT.MODE];
  if (mode >= 0x20 && mode <= 0x29) throw new BlockedCommandError('side-light', `step ${i}: mode 0x${hex(mode)}`);
  if (!(mode <= 19 || mode === PER_KEY_MODE)) throw bad(tx, i, `unknown lighting mode 0x${hex(mode)}`);
  if (b[LIGHT.TRAILER] !== 0xaa || b[LIGHT.TRAILER + 1] !== 0x55) throw bad(tx, i, 'lighting packet without AA 55');
}

function bad(tx: Transaction, i: number, msg: string): BlockedCommandError {
  return new BlockedCommandError('malformed', `${tx.name}${i >= 0 ? ` step ${i}` : ''}: ${msg}`);
}
const hex = (n: number) => n.toString(16).padStart(2, '0');
