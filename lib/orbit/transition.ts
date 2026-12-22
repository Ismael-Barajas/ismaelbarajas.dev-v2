/**
 * The trip to /orbit: a dither that spreads over the page, covers the route
 * change, and dissolves off the globe. Same shape as lib/introStore.ts: a
 * module-level store the overlay (components/orbit/OrbitTransition.tsx)
 * subscribes to. The overlay lives in Layout, above the page, so it outlives
 * whatever started it.
 *
 *   idle -> cover -> hold -> reveal -> idle
 *
 * Every phase ends by itself. Nothing a page does, or fails to do, can leave
 * the screen covered.
 */

export const COVER_MS = 550;
export const REVEAL_MS = 500;
/**
 * How long to wait, fully covered, for the globe's first frame. Usually well
 * under half a second; on a slow connection the page is shown as it is.
 */
export const HOLD_MAX_MS = 1900;

export type TransitionPhase = "idle" | "cover" | "hold" | "reveal";

export interface TransitionState {
  phase: TransitionPhase;
  /** performance.now() when the phase began. */
  since: number;
  /** Where on the screen it spreads from, in CSS pixels. */
  origin: { x: number; y: number };
  /** How covered the screen was when `reveal` began: 1 unless it was cut short. */
  from: number;
}

export const IDLE: TransitionState = { phase: "idle", since: 0, origin: { x: 0, y: 0 }, from: 0 };

let state = IDLE;
let timer: ReturnType<typeof setTimeout> | undefined;

let listeners: Array<() => void> = [];

export function subscribe(listener: () => void) {
  listeners = [...listeners, listener];
  return () => {
    listeners = listeners.filter((l) => l !== listener);
  };
}

export const getState = (): TransitionState => state;
export const getServerState = (): TransitionState => IDLE;

function enter(phase: TransitionPhase, patch: Partial<TransitionState>, ms: number, then: () => void) {
  clearTimeout(timer);
  state = { ...state, ...patch, phase, since: performance.now() };
  timer = setTimeout(then, ms);
  listeners.forEach((l) => l());
}

function finish() {
  clearTimeout(timer);
  state = IDLE;
  listeners.forEach((l) => l());
}

const reveal = (from: number) => enter("reveal", { from }, REVEAL_MS * from, finish);

/**
 * Starts the trip; `navigate` runs once the screen is covered. Does nothing
 * if one is already under way. A navigation that rejects uncovers the page.
 */
export function startTransition(
  origin: { x: number; y: number },
  navigate: () => Promise<unknown>,
): boolean {
  if (state.phase !== "idle") return false;
  enter("cover", { origin, from: 0 }, COVER_MS, () => {
    enter("hold", {}, HOLD_MAX_MS, () => reveal(1));
    const trip = state;
    navigate().catch(() => {
      if (state === trip) cancelTransition();
    });
  });
  return true;
}

/** The globe is on screen underneath. */
export function arrive() {
  if (state.phase === "hold") reveal(1);
}

/** Navigation failed or the visitor went somewhere else: uncover, from however far it got. */
export function cancelTransition() {
  if (state.phase === "hold") reveal(1);
  else if (state.phase === "cover") {
    const covered = Math.min((performance.now() - state.since) / COVER_MS, 1);
    if (covered > 0) reveal(covered);
    else finish();
  }
}

/** Test-only reset. */
export function resetTransition() {
  clearTimeout(timer);
  state = IDLE;
  listeners = [];
}
