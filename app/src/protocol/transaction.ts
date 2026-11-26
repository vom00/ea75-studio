// A transaction is the only unit the transport accepts: a named, ordered list of steps whose command headers are
// checked against the allowlist before anything is sent (see guard.ts).

export type Step =
  /** 64-byte command packet (starts 04 OP). ack = read the feature report back afterwards. pace overrides the delay. */
  | { kind: 'cmd'; bytes: Uint8Array; ack: boolean; pace?: number }
  /** 64-byte data packet announced by the previous header's count. */
  | { kind: 'data'; bytes: Uint8Array; ack: boolean; pace?: number }
  /** 4096-byte page on the screen interface (LCD upload only). */
  | { kind: 'page'; bytes: Uint8Array }
  /** Read up to `max` table packets after a 04 F5 request. */
  | { kind: 'readTable'; max: number }
  | { kind: 'wait'; ms: number };

export interface Transaction {
  /** Human label, shown in the log. */
  name: string;
  /** The transaction's verb (one of TX_OPS). */
  op: number;
  steps: Step[];
}

export interface TxResult {
  name: string;
  acks: Uint8Array[];
  table?: Uint8Array;
  /** Checksum the keyboard reported in its commit reply (0 when it reports none). */
  checksum?: number;
  /** Screen upload: what the screen interface sent back after each page (null = nothing within 300 ms). */
  pageAcks?: (Uint8Array | null)[];
  warnings: string[];
}
