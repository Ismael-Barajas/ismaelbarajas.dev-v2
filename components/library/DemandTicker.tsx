'use client';

import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';

/**
 * Drives R3F's demand-mode loop at a capped frame rate. With
 * frameloop="demand" nothing renders unless something calls invalidate(),
 * so this is how the reduced tier halves the shader cost. fps 0 renders
 * only the frames React itself requests (mount, prop changes).
 */
export default function DemandTicker({ fps }: { fps: number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (fps <= 0) return;
    const interval = 1000 / fps;
    let last = 0;
    let raf = 0;
    const tick = (now: number) => {
      if (now - last >= interval) {
        last = now;
        invalidate();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [fps, invalidate]);
  return null;
}
