/**
 * Server-only loader for /orbit's satellites, used by getStaticProps.
 *
 * CelesTrak is a volunteer-run service with firm rules
 * (https://celestrak.org/usage-policy.php): each data set may be downloaded
 * once per update, a repeat gets a 403, and an IP with 50 errors in two hours
 * is firewalled. So this asks for one group at a time, stops at the first
 * answer that isn't a 200, never retries, and then leaves CelesTrak alone for
 * COOLDOWN_SECONDS.
 *
 * The cooldown matters because of how a failed revalidation works: throwing
 * from getStaticProps is what keeps the last good page up, but Vercel then
 * tries again 30 seconds later.
 */
import { Redis } from "@upstash/redis";
import { GROUPS, buildCatalog, type GpRecord, type Group, type OrbitData } from "./satellites";

/** How often the page is rebuilt with fresh elements. */
export const REVALIDATE_SECONDS = 12 * 60 * 60;
/** How long CelesTrak is left alone after a failure. */
export const COOLDOWN_SECONDS = 12 * 60 * 60;
/** For all the downloads together; a build gives a page 60 s. */
const TIMEOUT_MS = 40_000;
const COOLDOWN_KEY = "orbit:celestrak-cooldown";

const groupUrl = (group: Group) =>
  `https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=JSON`;

/**
 * Only the production deployment talks to CelesTrak. Development renders the
 * page on every request, and previews and local builds come too often for the
 * once-per-update rule. ORBIT_LIVE_DATA=1 opts a local build in.
 */
export const liveDataEnabled = (): boolean =>
  process.env.NODE_ENV === "production" &&
  (process.env.VERCEL_ENV
    ? process.env.VERCEL_ENV === "production"
    : process.env.ORBIT_LIVE_DATA === "1");

// --- Cooldown ---

/** Also kept in memory: it covers a missing or unreachable Redis on this instance. */
let cooldownUntil = 0;

const redis = (): Redis | null =>
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? Redis.fromEnv()
    : null;

async function inCooldown(): Promise<boolean> {
  if (Date.now() < cooldownUntil) return true;
  try {
    return Boolean(await redis()?.exists(COOLDOWN_KEY));
  } catch (error) {
    console.error("orbit: Upstash unavailable, using the in-memory cooldown", error);
    return false;
  }
}

async function startCooldown() {
  cooldownUntil = Date.now() + COOLDOWN_SECONDS * 1000;
  try {
    await redis()?.set(COOLDOWN_KEY, 1, { ex: COOLDOWN_SECONDS });
  } catch (error) {
    console.error("orbit: could not store the CelesTrak cooldown", error);
  }
}

/** Test-only reset. */
export function resetCooldown() {
  cooldownUntil = 0;
}

// --- Loading ---

/** Every group, in order. Throws on the first one that doesn't arrive. */
export async function fetchCatalog(): Promise<OrbitData> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const groups = {} as Record<Group, GpRecord[]>;
  for (const group of GROUPS) {
    const res = await fetch(groupUrl(group), { signal });
    if (res.status !== 200) throw new Error(`CelesTrak answered ${res.status} for ${group}`);
    const records: unknown = await res.json();
    // An unknown group is a 200 with a sentence in it.
    if (!Array.isArray(records) || !records.length) {
      throw new Error(`CelesTrak sent no records for ${group}`);
    }
    groups[group] = records;
  }
  const satellites = buildCatalog(groups);
  if (!satellites.length) throw new Error("CelesTrak sent no usable records");
  return { satellites, fetchedAt: new Date().toISOString() };
}

async function loadSnapshot(): Promise<OrbitData> {
  const { default: snapshot } = await import("./snapshot.json");
  return snapshot as unknown as OrbitData;
}

/**
 * The satellites for one render of the page. `building` is a `next build`,
 * where there is no earlier page to fall back on and the snapshot stands in.
 * After that a failure throws, and Next keeps serving the last good page.
 */
export async function loadOrbitData({ building }: { building: boolean }): Promise<OrbitData> {
  if (!liveDataEnabled()) return loadSnapshot();
  try {
    if (await inCooldown()) throw new Error("CelesTrak is in cooldown after an earlier failure");
    try {
      return await fetchCatalog();
    } catch (error) {
      await startCooldown();
      throw error;
    }
  } catch (error) {
    if (!building) throw error;
    console.warn("orbit: building with the committed snapshot:", (error as Error).message);
    return loadSnapshot();
  }
}
