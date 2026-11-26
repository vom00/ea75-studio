// Live apply for the Per-key page: once edits settle, the newest colors go to the keyboard. One send runs at a time;
// edits made while it runs are sent once it finishes (only the latest state, never a backlog). The packets are the
// ones Send to keyboard uses (perKeyTx, as in applyPerKey); the send is quiet, so live edits don't pop a toast each time.
// Errors still go to the log.
import { perKeyTx } from '../protocol/packets.ts';
import { perKeyMap } from './actions.ts';
import { device } from './device.ts';
import { getState, isDirty, markApplied } from './store.ts';

let running = false;
let again = false;

export async function sendPerKeyLive(): Promise<void> {
  if (running) { again = true; return; }
  running = true;
  try {
    do {
      again = false;
      const { doc, lib } = getState();
      const p = doc.perKey;
      if (!device.connected || !isDirty(lib, 'perKey', p)) break;
      device.stopStream();
      const r = await device.send('Per-key colors', perKeyTx(perKeyMap(p.colors), p.brightness), { quiet: true });
      if (!r) break;
      markApplied('perKey', p);
    } while (again);
  } finally {
    running = false;
  }
}
