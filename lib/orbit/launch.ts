/**
 * The ways into /orbit: the satellite in the hero and the terminal's `orbit`
 * and `launch` commands. Nothing else on the site links there.
 */
import type { NextRouter } from "next/router";
import { reducedMotion } from "../navLog";
import { getTier } from "../perfStore";
import { startTransition } from "./transition";

export const ORBIT_PATH = "/orbit";
export const EARTH_MAP = "/orbit/earth.webp";

/** Whether this visitor gets the countdown and the transition at all. */
export const canAnimate = (): boolean => getTier() !== "low" && !reducedMotion();

/** Goes to /orbit, through the dither unless the visitor would rather not. */
export function goToOrbit(router: NextRouter, origin?: { x: number; y: number }) {
  if (!canAnimate()) {
    void router.push(ORBIT_PATH);
    return;
  }
  // These download while the dither spreads. A failure here just means the
  // page fetches them itself.
  void router.prefetch(ORBIT_PATH).catch(() => {});
  void import("components/orbit/Globe").catch(() => {});
  new Image().src = EARTH_MAP;
  startTransition(
    origin ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 },
    () => router.push(ORBIT_PATH),
  );
}

// --- Countdown ---

/** Between the terminal's countdown lines. */
export const COUNT_MS = 400;

let count: ReturnType<typeof setTimeout> | undefined;

export const isCounting = (): boolean => count !== undefined;

/** Prints `lines` one beat apart, then lifts off. A second call while it runs is ignored. */
export function startCountdown(
  lines: readonly string[],
  print: (line: string) => void,
  liftoff: () => void,
) {
  if (isCounting()) return;
  const next = (i: number) => {
    if (i === lines.length) {
      count = undefined;
      liftoff();
      return;
    }
    print(lines[i]);
    count = setTimeout(() => next(i + 1), COUNT_MS);
  };
  next(0);
}

/** Calls it off; returns whether there was anything to call off. */
export function abortCountdown(): boolean {
  if (!isCounting()) return false;
  clearTimeout(count);
  count = undefined;
  return true;
}
