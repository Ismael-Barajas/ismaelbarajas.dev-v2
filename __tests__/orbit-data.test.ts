import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const redisStore = vi.hoisted(() => ({ exists: vi.fn(), set: vi.fn() }));
vi.mock("@upstash/redis", () => ({ Redis: { fromEnv: () => redisStore } }));

import { COOLDOWN_SECONDS, liveDataEnabled, loadOrbitData, resetCooldown } from "lib/orbit/load";
import {
  GROUPS,
  ISS_ID,
  REDUCED_COUNT,
  TARGET_COUNT,
  buildCatalog,
  countForTier,
  sampleEvenly,
  spreadOrder,
  toRow,
  type GpRecord,
  type Group,
} from "lib/orbit/satellites";
import snapshot from "lib/orbit/snapshot.json";

const record = (id: number, over: Partial<GpRecord> & Record<string, unknown> = {}): GpRecord =>
  ({
  OBJECT_NAME: `SAT ${id}`,
  OBJECT_ID: "1998-067A",
  EPOCH: "2026-12-21T13:49:43.558176",
  MEAN_MOTION: 15.49941857,
  ECCENTRICITY: 0.0006943,
  INCLINATION: 51.6323,
  RA_OF_ASC_NODE: 92.6251,
  ARG_OF_PERICENTER: 152.4222,
  MEAN_ANOMALY: 207.7137,
  EPHEMERIS_TYPE: 0,
  CLASSIFICATION_TYPE: "U",
  NORAD_CAT_ID: id,
  ELEMENT_SET_NO: 999,
  REV_AT_EPOCH: 60080,
  BSTAR: 0.000081143,
  MEAN_MOTION_DOT: 0.00004169,
  MEAN_MOTION_DDOT: 0,
  ...over,
  }) as GpRecord;
const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => record(from + i));

const groups: Record<Group, GpRecord[]> = {
  stations: [record(48274), record(ISS_ID, { OBJECT_NAME: "ISS (ZARYA)" })],
  "gps-ops": range(30_000, 32),
  // Overlaps the stations, as CelesTrak's list does.
  visual: [record(ISS_ID), ...range(10_000, 150)],
  starlink: range(100_000, 9000),
};

describe("toRow", () => {
  it("keeps only what SGP4 needs, six-digit catalog numbers included", () => {
    expect(toRow(record(101_383, { OBJECT_NAME: "GPS BIIR-5  (PRN 22) " }))).toEqual([
      "GPS BIIR-5 (PRN 22)",
      101_383,
      "2026-12-21T13:49:43.558176",
      15.49941857,
      0.0006943,
      51.6323,
      92.6251,
      152.4222,
      207.7137,
      0.000081143,
    ]);
  });

  it("reads numbers sent as strings", () => {
    expect(toRow(record(1, { MEAN_MOTION: "15.5", NORAD_CAT_ID: "25544" }))?.slice(1, 4)).toEqual([
      25544,
      "2026-12-21T13:49:43.558176",
      15.5,
    ]);
  });

  it("rejects records with missing or unusable elements", () => {
    for (const bad of [
      { MEAN_MOTION: undefined },
      { MEAN_MOTION: 0 },
      { ECCENTRICITY: null },
      { BSTAR: "" },
      { EPOCH: "soon" },
      { OBJECT_NAME: undefined },
      { NORAD_CAT_ID: "A0001" },
    ]) {
      expect(toRow(record(1, bad as Partial<GpRecord>))).toBeNull();
    }
  });
});

describe("sampling", () => {
  it("spreads a sample over the whole list", () => {
    expect(sampleEvenly([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 5)).toEqual([0, 2, 4, 6, 8]);
    expect(sampleEvenly([1, 2], 5)).toEqual([1, 2]);
    expect(sampleEvenly([1, 2], 0)).toEqual([]);
  });

  it("orders a list so its front half is spread out too", () => {
    expect(spreadOrder([0, 1, 2, 3, 4, 5, 6, 7])).toEqual([0, 4, 2, 6, 1, 5, 3, 7]);
    expect(spreadOrder([0, 1, 2, 3, 4]).sort()).toEqual([0, 1, 2, 3, 4]);
    expect(spreadOrder([7])).toEqual([7]);
    expect(spreadOrder([])).toEqual([]);
  });
});

describe("buildCatalog", () => {
  const catalog = buildCatalog(groups);
  const ids = catalog.map((r) => r[1]);

  it("fills up to the target without duplicates, led by the ISS", () => {
    expect(catalog).toHaveLength(TARGET_COUNT);
    expect(new Set(ids).size).toBe(TARGET_COUNT);
    expect(ids[0]).toBe(ISS_ID);
    expect(catalog[0][0]).toBe("ISS (ZARYA)");
  });

  it("keeps every named satellite, and in the reduced tier's share of the list", () => {
    const front = new Set(ids.slice(0, REDUCED_COUNT));
    for (const r of [...groups.stations, ...groups["gps-ops"], ...groups.visual]) {
      expect(front.has(Number(r.NORAD_CAT_ID))).toBe(true);
    }
  });

  it("samples Starlink across the constellation, in the reduced share as well", () => {
    for (const share of [ids, ids.slice(0, REDUCED_COUNT)]) {
      const starlink = share.filter((id) => id >= 100_000).sort((a, b) => a - b);
      const thirds = [0, 1, 2].map(
        (t) => starlink.filter((id) => Math.floor((id - 100_000) / 3000) === t).length,
      );
      expect(Math.max(...thirds) - Math.min(...thirds)).toBeLessThan(starlink.length * 0.15);
    }
  });

  it("draws fewer on the reduced tier", () => {
    expect(countForTier("full", 800)).toBe(800);
    expect(countForTier("reduced", 800)).toBe(300);
    expect(countForTier("low", 800)).toBe(800);
    expect(countForTier("reduced", 120)).toBe(120);
  });
});

describe("the committed snapshot", () => {
  it("is a full catalog that fits in Next's page data budget", () => {
    expect(snapshot.satellites).toHaveLength(TARGET_COUNT);
    expect(snapshot.satellites[0][1]).toBe(ISS_ID);
    expect(new Set(snapshot.satellites.map((r) => r[1])).size).toBe(TARGET_COUNT);
    expect(snapshot.satellites.every((r) => r.length === 10)).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(snapshot))).toBeLessThan(110_000);
  });
});

describe("loadOrbitData", () => {
  const originalEnv = process.env;
  const fetchMock = vi.fn();
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const groupOf = (url: string) => new URL(url).searchParams.get("GROUP") as Group;

  const setEnv = (env: Record<string, string | undefined>) => {
    process.env = {
      ...originalEnv,
      NODE_ENV: "production",
      VERCEL_ENV: "production",
      ORBIT_LIVE_DATA: undefined,
      UPSTASH_REDIS_REST_URL: undefined,
      UPSTASH_REDIS_REST_TOKEN: undefined,
      ...env,
    } as NodeJS.ProcessEnv;
    // Assigning undefined to process.env's copy keeps the key; drop them.
    for (const [k, v] of Object.entries(process.env)) if (v === undefined) delete process.env[k];
  };

  beforeEach(() => {
    setEnv({});
    resetCooldown();
    fetchMock.mockReset().mockImplementation(async (url: string) => ok(groups[groupOf(url)]));
    redisStore.exists.mockReset().mockResolvedValue(0);
    redisStore.set.mockReset().mockResolvedValue("OK");
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("is live only on the production deployment, or when asked for", () => {
    expect(liveDataEnabled()).toBe(true);
    setEnv({ VERCEL_ENV: "preview", ORBIT_LIVE_DATA: "1" });
    expect(liveDataEnabled()).toBe(false);
    setEnv({ VERCEL_ENV: undefined });
    expect(liveDataEnabled()).toBe(false);
    setEnv({ VERCEL_ENV: undefined, ORBIT_LIVE_DATA: "1" });
    expect(liveDataEnabled()).toBe(true);
    setEnv({ NODE_ENV: "development", ORBIT_LIVE_DATA: "1" });
    expect(liveDataEnabled()).toBe(false);
  });

  it("uses the snapshot without a request in development and previews", async () => {
    for (const env of [{ NODE_ENV: "development" }, { VERCEL_ENV: "preview" }]) {
      setEnv(env);
      expect((await loadOrbitData({ building: false })).fetchedAt).toBe(snapshot.fetchedAt);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks for each group once, as JSON", async () => {
    const data = await loadOrbitData({ building: true });
    expect(data.satellites).toHaveLength(TARGET_COUNT);
    expect(fetchMock.mock.calls.map(([url]) => groupOf(url))).toEqual([...GROUPS]);
    for (const [url] of fetchMock.mock.calls) expect(url).toContain("FORMAT=JSON");
    expect(redisStore.set).not.toHaveBeenCalled();
  });

  it.each([403, 404, 500])("stops at a %i, never retries, and builds from the snapshot", async (status) => {
    fetchMock.mockImplementation(async (url: string) =>
      groupOf(url) === "gps-ops" ? new Response("no", { status }) : ok(groups[groupOf(url)]),
    );
    const data = await loadOrbitData({ building: true });
    expect(data.fetchedAt).toBe(snapshot.fetchedAt);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back on a network error, a non-JSON body and an empty group", async () => {
    for (const answer of [
      () => Promise.reject(new TypeError("fetch failed")),
      () => Promise.resolve(new Response("No GP data found", { status: 200 })),
      () => Promise.resolve(ok([])),
    ]) {
      resetCooldown();
      fetchMock.mockReset().mockImplementation(answer);
      expect((await loadOrbitData({ building: true })).fetchedAt).toBe(snapshot.fetchedAt);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it("throws on a failed revalidation, so Next keeps the last good page", async () => {
    fetchMock.mockResolvedValue(new Response("no", { status: 403 }));
    await expect(loadOrbitData({ building: false })).rejects.toThrow("403");
  });

  it("leaves CelesTrak alone for the cooldown after a failure", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fetchMock.mockResolvedValueOnce(new Response("no", { status: 403 }));
    await expect(loadOrbitData({ building: false })).rejects.toThrow();
    // Vercel's retries, every 30 s.
    for (let i = 0; i < 5; i += 1) {
      vi.advanceTimersByTime(30_000);
      await expect(loadOrbitData({ building: false })).rejects.toThrow("cooldown");
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(COOLDOWN_SECONDS * 1000);
    await expect(loadOrbitData({ building: false })).resolves.toBeTruthy();
  });

  it("shares the cooldown between instances through Redis", async () => {
    setEnv({ UPSTASH_REDIS_REST_URL: "https://redis.test", UPSTASH_REDIS_REST_TOKEN: "t" });
    fetchMock.mockResolvedValueOnce(new Response("no", { status: 403 }));
    await expect(loadOrbitData({ building: false })).rejects.toThrow("403");
    expect(redisStore.set).toHaveBeenCalledWith(expect.any(String), 1, { ex: COOLDOWN_SECONDS });

    // Another instance: nothing in memory, but Redis remembers.
    resetCooldown();
    redisStore.exists.mockResolvedValue(1);
    await expect(loadOrbitData({ building: false })).rejects.toThrow("cooldown");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("still works when Redis is down", async () => {
    setEnv({ UPSTASH_REDIS_REST_URL: "https://redis.test", UPSTASH_REDIS_REST_TOKEN: "t" });
    redisStore.exists.mockRejectedValue(new Error("down"));
    redisStore.set.mockRejectedValue(new Error("down"));
    await expect(loadOrbitData({ building: false })).resolves.toBeTruthy();
    fetchMock.mockResolvedValue(new Response("no", { status: 403 }));
    await expect(loadOrbitData({ building: false })).rejects.toThrow("403");
    await expect(loadOrbitData({ building: false })).rejects.toThrow("cooldown");
  });
});
