// EA75 Max wired protocol constants. Every value here is documented in analysis/PROTOCOL.md with its evidence level.

export const USB_VID = 0x0c45; // SONiX
export const USB_PID = 0x800a; // EPOMAKER x AULA EA75 Max, wired
export const DONGLE_VID = 0x05ac; // 2.4G receiver (from the official config file)
export const DONGLE_PID = 0x024f;

export const CMD_USAGE_PAGE = 0xff13; // MI_03: 64-byte feature reports, report ID 0
export const LCD_USAGE_PAGE = 0xff68; // MI_02: 4096-byte output reports, report ID 0
export const NOTIFY_USAGE_PAGE = 0xffff; // MI_01 COL05: keyboard -> host notifications

export const PACKET_LEN = 64;
export const PAGE_LEN = 4096;
export const CMD_PREFIX = 0x04;
export const DEFAULT_DELAY_MS = 35; // <cmd_delaytime value="35"/>; matches the 35-38 ms spacing in the capture

/** Opcodes the app may send. Anything else is refused by guard.ts. */
export const Op = {
  Begin: 0x18,
  Commit: 0x02,
  Apply: 0xf0,
  Lighting: 0x13,
  PerKeyTable: 0x23,
  Options: 0x17,
  KeyLayerTop: 0x11,
  KeyLayerFn: 0x27,
  MacroBegin: 0x19,
  MacroData: 0x15,
  Clock: 0x28,
  LcdUpload: 0x72,
  Stream: 0x20,
  ReadPerKey: 0xf5,
} as const;
export type OpCode = (typeof Op)[keyof typeof Op];

/** Framing packets that may appear inside any transaction. */
export const FRAMING_OPS: ReadonlySet<number> = new Set([Op.Begin, Op.Commit, Op.Apply]);

/** Transaction opcodes (the "verb" of a write). */
export const TX_OPS: ReadonlySet<number> = new Set([
  Op.Lighting, Op.PerKeyTable, Op.Options, Op.KeyLayerTop, Op.KeyLayerFn, Op.MacroData, Op.Clock, Op.LcdUpload,
  Op.Stream, Op.ReadPerKey,
]);

export const TRAILER = [0xaa, 0x55] as const;

/** Lighting data packet byte offsets (op 0x13). */
export const LIGHT = { MODE: 0, R: 1, G: 2, B: 3, RAINBOW: 8, BRIGHT: 9, SPEED: 10, DIR: 11, TRAILER: 14 } as const;
export const PER_KEY_MODE = 0x80;
export const MAX_LEVEL = 5;
export const TABLE_PACKETS = 9; // 576 bytes = [index R G B] x 144
export const TABLE_BYTES = TABLE_PACKETS * PACKET_LEN;

/** Functions that exist in the official app or the protocol family but must never be sent. */
export const BLOCKED_FUNCTIONS = [
  { id: 'firmware-update', name: 'Firmware update', why: 'Hard rule: no firmware, flash or update commands. The official app runs an external updater.' },
  { id: 'bootloader', name: 'Bootloader / DFU / IAP', why: 'Hard rule: never enter or talk to the bootloader.' },
  { id: 'factory-reset', name: 'Factory reset', why: 'Hard rule: wipes everything; command not identified.' },
  { id: 'reset-keyboard', name: 'Reset keyboard', why: 'Hard rule: clears stored data; command not identified.' },
  { id: 'side-light', name: 'Side light modes 0x20-0x29', why: 'Not present on this model; hidden code path only.' },
  { id: 'unknown-opcode', name: 'Any opcode not in the allowlist', why: 'Unknown effect; may reset or brick the firmware.' },
] as const;
export type BlockedId = (typeof BLOCKED_FUNCTIONS)[number]['id'];
