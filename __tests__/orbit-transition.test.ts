import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COUNT_MS, abortCountdown, isCounting, startCountdown } from "lib/orbit/launch";
import {
  COVER_MS,
  HOLD_MAX_MS,
  REVEAL_MS,
  arrive,
  cancelTransition,
  getState,
  resetTransition,
  startTransition,
  subscribe,
} from "lib/orbit/transition";

const origin = { x: 10, y: 20 };
const phase = () => getState().phase;
/** A navigation that never finishes, like one on a dead connection. */
const stuck = () => new Promise<never>(() => {});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
});
afterEach(() => {
  resetTransition();
  abortCountdown();
  vi.useRealTimers();
});

describe("the transition", () => {
  it("covers, navigates, waits for the globe, then reveals", async () => {
    const navigate = vi.fn().mockResolvedValue(true);
    const seen: string[] = [];
    subscribe(() => seen.push(phase()));

    expect(startTransition(origin, navigate)).toBe(true);
    expect(getState()).toMatchObject({ phase: "cover", origin });
    await vi.advanceTimersByTimeAsync(COVER_MS - 1);
    expect(navigate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(phase()).toBe("hold");

    arrive();
    expect(getState()).toMatchObject({ phase: "reveal", from: 1 });
    await vi.advanceTimersByTimeAsync(REVEAL_MS);
    expect(seen).toEqual(["cover", "hold", "reveal", "idle"]);
  });

  it("animates for no more than about a second, and never lasts over three", () => {
    expect(COVER_MS + REVEAL_MS).toBeLessThanOrEqual(1100);
    expect(COVER_MS + HOLD_MAX_MS + REVEAL_MS).toBeLessThan(3000);
  });

  it("clears even if the page never arrives", async () => {
    startTransition(origin, stuck);
    await vi.advanceTimersByTimeAsync(COVER_MS + HOLD_MAX_MS + REVEAL_MS);
    expect(phase()).toBe("idle");
  });

  it("clears when navigation fails", async () => {
    startTransition(origin, () => Promise.reject(new Error("offline")));
    await vi.advanceTimersByTimeAsync(COVER_MS);
    expect(phase()).toBe("reveal");
    await vi.advanceTimersByTimeAsync(REVEAL_MS);
    expect(phase()).toBe("idle");
  });

  it("backs out from where it got to, without navigating", async () => {
    const navigate = vi.fn(stuck);
    startTransition(origin, navigate);
    await vi.advanceTimersByTimeAsync(COVER_MS / 2);
    cancelTransition();
    expect(phase()).toBe("reveal");
    expect(getState().from).toBeCloseTo(0.5);
    await vi.advanceTimersByTimeAsync(REVEAL_MS);
    expect(phase()).toBe("idle");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("ignores a second start, and arrivals nobody was waiting for", () => {
    arrive();
    cancelTransition();
    expect(phase()).toBe("idle");
    expect(startTransition(origin, stuck)).toBe(true);
    expect(startTransition(origin, stuck)).toBe(false);
    arrive();
    expect(phase()).toBe("cover");
  });

  it("isn't cut short by an earlier trip's late failure", async () => {
    let fail = (_: Error) => {};
    startTransition(origin, () => new Promise((_, reject) => (fail = reject)));
    await vi.advanceTimersByTimeAsync(COVER_MS + HOLD_MAX_MS + REVEAL_MS);
    startTransition(origin, stuck);
    await vi.advanceTimersByTimeAsync(COVER_MS);
    fail(new Error("late"));
    await vi.advanceTimersByTimeAsync(0);
    expect(phase()).toBe("hold");
  });
});

describe("the countdown", () => {
  it("prints a line per beat, then lifts off once", async () => {
    const printed: string[] = [];
    const liftoff = vi.fn();
    startCountdown(["T-2", "T-1"], (l) => printed.push(l), liftoff);
    startCountdown(["again"], (l) => printed.push(l), liftoff);
    expect(printed).toEqual(["T-2"]);
    await vi.advanceTimersByTimeAsync(COUNT_MS);
    expect(printed).toEqual(["T-2", "T-1"]);
    expect(liftoff).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(COUNT_MS);
    expect(liftoff).toHaveBeenCalledTimes(1);
    expect(isCounting()).toBe(false);
  });

  it("can be called off", async () => {
    const liftoff = vi.fn();
    startCountdown(["T-1"], () => {}, liftoff);
    expect(abortCountdown()).toBe(true);
    expect(abortCountdown()).toBe(false);
    await vi.advanceTimersByTimeAsync(COUNT_MS * 5);
    expect(liftoff).not.toHaveBeenCalled();
  });
});
