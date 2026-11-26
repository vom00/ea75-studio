// A clock for live output that keeps going when the tab is in the background. Browsers stop requestAnimationFrame
// and slow main-thread timers in hidden tabs, which would freeze the keyboard while you use another app; a
// dedicated worker's timer is not slowed that way, so it sends the ticks.
const SOURCE = 'let id=null;onmessage=(e)=>{clearInterval(id);id=e.data>0?setInterval(()=>postMessage(0),e.data):null};';
let url: string | null = null;

/** Calls `onTick` every `intervalMs` until the returned function is called. */
export function startTicker(intervalMs: number, onTick: () => void): () => void {
  try {
    url ??= URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = () => onTick();
    w.postMessage(intervalMs);
    return () => w.terminate();
  } catch {
    const id = setInterval(onTick, intervalMs);
    return () => clearInterval(id);
  }
}
