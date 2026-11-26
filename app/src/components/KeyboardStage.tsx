// The keyboard on a page's stage, flat or in 3D. The flat drawing always keeps its place in the layout, so switching
// never moves anything below it. The 3D view is laid over it and fades in once its first frame is drawn; then the
// flat drawing is hidden (and its animation paused) until 3D is switched off, when the 3D view fades out over it.
import { lazy, Suspense, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Keyboard } from './Keyboard.tsx';
import type { KeyboardProps } from './Keyboard.tsx';
import { block3D } from './view3d.ts';

const Keyboard3D = lazy(() => import('./Keyboard3D.tsx'));
const EASE = [0.16, 1, 0.3, 1] as const;

export function KeyboardStage({ view3d, ...p }: KeyboardProps & { view3d: boolean }) {
  const [ready, setReady] = useState(false);
  const [covered, setCovered] = useState(false);
  useEffect(() => { if (!view3d) { setReady(false); setCovered(false); } }, [view3d]);
  const hideFlat = view3d && covered;

  return (
    <div className="kb-stack">
      <div className="kb-flat" style={hideFlat ? { visibility: 'hidden' } : undefined}>
        <Keyboard {...p} tool={view3d ? 'none' : p.tool} paused={p.paused || hideFlat} />
      </div>
      <AnimatePresence>
        {view3d && (
          <motion.div
            key="3d"
            className="kb3d-layer"
            initial={{ opacity: 0 }}
            animate={{ opacity: ready ? 1 : 0, transition: { duration: 0.24, ease: EASE } }}
            exit={{ opacity: 0, transition: { duration: 0.17, ease: EASE } }}
            onAnimationComplete={() => { if (ready) setCovered(true); }}
          >
            <Suspense fallback={null}>
              <Keyboard3D
                colors={p.colors}
                animate={p.animate}
                paused={p.paused}
                label={`${p.label ?? 'Keyboard'}, in 3D`}
                onTap={p.onTap}
                onReady={() => setReady(true)}
                onUnavailable={block3D}
              />
            </Suspense>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
