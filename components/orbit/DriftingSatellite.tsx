import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/router";
import { useIntroStage, usePerformanceTier } from "hooks";
import { goToOrbit } from "lib/orbit/launch";
import SatelliteGlyph from "./SatelliteGlyph";

/**
 * Easter egg: now and then a tiny satellite crosses the top of the hero.
 * Catching it leads to /orbit. It slows down under the pointer, and its
 * button is 48px although what shows is half that.
 *
 * Out of the tab order on purpose: focus on something that leaves by itself
 * would be a trap, and the terminal's `orbit` is the keyboard's way in.
 */

const FIRST_DELAY_MS = 6_000;
const DELAY_MS = [22_000, 45_000] as const;
/** Crossing time per pixel, within limits, so phones and ultrawides feel alike. */
const MS_PER_PX = 14;
const CROSSING_MS = [11_000, 20_000] as const;
const HOVER_RATE = 0.25;
/** Height of the pass, as a share of the hero: over the name, under the nav. */
const BAND = [0.15, 0.29] as const;
const SIZE = 48;

const between = ([min, max]: readonly [number, number]) => min + Math.random() * (max - min);

const MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const useReducedMotion = () =>
  useSyncExternalStore(
    (cb) => {
      const query = window.matchMedia(MOTION_QUERY);
      query.addEventListener("change", cb);
      return () => query.removeEventListener("change", cb);
    },
    () => window.matchMedia(MOTION_QUERY).matches,
    // Hidden until the browser has been asked.
    () => true,
  );

interface Pass {
  /** Shares of the hero's height. */
  from: number;
  to: number;
  rightward: boolean;
}

const Drift = () => {
  const router = useRouter();
  const [pass, setPass] = useState<Pass | null>(null);
  const skyRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const flight = useRef<Animation | null>(null);

  // Between passes: wait, then send the next one.
  const passes = useRef(0);
  useEffect(() => {
    if (pass) return;
    const delay = passes.current === 0 ? FIRST_DELAY_MS : between(DELAY_MS);
    const timer = setTimeout(() => {
      passes.current += 1;
      setPass({ from: between(BAND), to: between(BAND), rightward: Math.random() < 0.5 });
    }, delay);
    return () => clearTimeout(timer);
  }, [pass]);

  useEffect(() => {
    const sky = skyRef.current;
    const button = buttonRef.current;
    if (!pass || !sky || !button) return;
    const { width, height } = sky.getBoundingClientRect();
    const [left, right] = [-SIZE, width];
    const [x0, x1] = pass.rightward ? [left, right] : [right, left];
    const tilt = pass.rightward ? 14 : -14;
    const animation = button.animate(
      [
        { transform: `translate(${x0}px, ${pass.from * height}px) rotate(${-tilt}deg)` },
        { transform: `translate(${x1}px, ${pass.to * height}px) rotate(${tilt}deg)` },
      ],
      {
        duration: Math.min(Math.max(width * MS_PER_PX, CROSSING_MS[0]), CROSSING_MS[1]),
        fill: "both",
      },
    );
    animation.onfinish = () => setPass(null);
    flight.current = animation;
    return () => {
      animation.onfinish = null;
      animation.cancel();
    };
  }, [pass]);

  const setRate = (rate: number) => flight.current?.updatePlaybackRate(rate);

  const onClick = () => {
    const box = buttonRef.current?.getBoundingClientRect();
    if (!box) return;
    goToOrbit(router, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
    // The transition draws its own from here.
    setPass(null);
  };

  return (
    <div ref={skyRef} className="pointer-events-none absolute inset-0 z-[2] overflow-hidden">
      {pass && (
        <button
          ref={buttonRef}
          type="button"
          tabIndex={-1}
          aria-label="A passing satellite"
          onClick={onClick}
          onPointerEnter={() => setRate(HOVER_RATE)}
          onPointerLeave={() => setRate(1)}
          className="pointer-events-auto absolute left-0 top-0 flex cursor-pointer items-center justify-center opacity-80 will-change-transform hover:opacity-100"
          style={{
            width: SIZE,
            height: SIZE,
            // The hero wears the same accent; the text color sets this apart.
            color: "color-mix(in srgb, var(--now-playing-accent), var(--text) 45%)",
          }}
        >
          <SatelliteGlyph className="h-[11px] w-[22px] drop-shadow-[0_0_3px_var(--background)]" />
        </button>
      )}
    </div>
  );
};

const DriftingSatellite = () => {
  const { tier } = usePerformanceTier();
  const reduced = useReducedMotion();
  const intro = useIntroStage();
  if (tier === "low" || reduced || intro !== "idle") return null;
  return <Drift />;
};

export default DriftingSatellite;
