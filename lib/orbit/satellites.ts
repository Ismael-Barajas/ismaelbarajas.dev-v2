/**
 * The satellites on /orbit: which ones, in what order, and the compact shape
 * they travel to the browser in. Pure and dependency-free, so the server
 * loader (lib/orbit/load.ts), the globe and the tests can all use it.
 */
import type { PerfTier } from "../perf";

/** The parts of a CelesTrak GP record (an OMM in JSON) this page reads. */
export interface GpRecord {
  OBJECT_NAME: string;
  NORAD_CAT_ID: number | string;
  EPOCH: string;
  MEAN_MOTION: number | string;
  ECCENTRICITY: number | string;
  INCLINATION: number | string;
  RA_OF_ASC_NODE: number | string;
  ARG_OF_PERICENTER: number | string;
  MEAN_ANOMALY: number | string;
  BSTAR: number | string;
}

/**
 * One satellite as page data: a tuple rather than an object, because 800
 * repeats of the key names would weigh more than the numbers. In order:
 * name, catalog number, epoch, mean motion, eccentricity, inclination, right
 * ascension, argument of perigee, mean anomaly, B*.
 *
 * json2satrec also copies the mean motion's derivatives, but SGP4 never reads
 * them, so they are not sent.
 */
export type SatelliteRow = [
  name: string,
  id: number,
  epoch: string,
  meanMotion: number,
  eccentricity: number,
  inclination: number,
  raan: number,
  argPerigee: number,
  meanAnomaly: number,
  bstar: number,
];

export interface OrbitData {
  /** Most important first, so a slice of the front is a good smaller set. */
  satellites: SatelliteRow[];
  /** When the elements were downloaded from CelesTrak, ISO 8601. */
  fetchedAt: string;
}

/** CelesTrak GROUP names, in the order they fill the list. Starlink is last: it is the filler. */
export const GROUPS = ["stations", "gps-ops", "visual", "starlink"] as const;
export type Group = (typeof GROUPS)[number];

export const ISS_ID = 25544;

/** How many satellites the page carries. */
export const TARGET_COUNT = 800;
/** How many of them the reduced tier draws. */
export const REDUCED_COUNT = 300;

export const countForTier = (tier: PerfTier, available: number): number =>
  Math.min(available, tier === "reduced" ? REDUCED_COUNT : TARGET_COUNT);

/** A row, or null for a record SGP4 couldn't use. */
export function toRow(record: GpRecord): SatelliteRow | null {
  const { OBJECT_NAME: name, EPOCH: epoch } = record;
  if (typeof name !== "string" || typeof epoch !== "string") return null;
  if (Number.isNaN(Date.parse(epoch.endsWith("Z") ? epoch : `${epoch}Z`))) return null;
  // Number(null) and Number("") are 0, which would pass as a real element.
  const num = (v: unknown) =>
    typeof v === "number" || (typeof v === "string" && v.trim()) ? Number(v) : NaN;
  const id = num(record.NORAD_CAT_ID);
  const elements = [
    num(record.MEAN_MOTION),
    num(record.ECCENTRICITY),
    num(record.INCLINATION),
    num(record.RA_OF_ASC_NODE),
    num(record.ARG_OF_PERICENTER),
    num(record.MEAN_ANOMALY),
    num(record.BSTAR),
  ] as const;
  if (!Number.isInteger(id) || !elements.every(Number.isFinite) || elements[0] <= 0) return null;
  return [name.replace(/\s+/g, " ").trim(), id, epoch, ...elements];
}

/** `k` items spread evenly over the list, in list order. */
export function sampleEvenly<T>(items: readonly T[], k: number): T[] {
  if (k >= items.length) return [...items];
  return Array.from({ length: Math.max(k, 0) }, (_, i) => items[Math.floor((i * items.length) / k)]);
}

/**
 * Reorders a list so that any prefix of it is itself spread over the whole:
 * first the item at 0, then 1/2, 1/4, 3/4, 1/8... (bit-reversed indices).
 */
export function spreadOrder<T>(items: readonly T[]): T[] {
  const bits = Math.ceil(Math.log2(Math.max(items.length, 1)));
  const reversed = (i: number) => {
    let r = 0;
    for (let b = 0; b < bits; b += 1) r = (r << 1) | ((i >> b) & 1);
    return r;
  };
  const out: T[] = [];
  for (let i = 0; i < 1 << bits; i += 1) {
    const at = reversed(i);
    if (at < items.length) out.push(items[at]);
  }
  return out;
}

/**
 * The page's list: every station, GPS satellite and bright satellite once,
 * then Starlink sampled evenly to fill up to `target`. The ISS leads.
 */
export function buildCatalog(
  groups: Record<Group, readonly GpRecord[]>,
  target = TARGET_COUNT,
): SatelliteRow[] {
  const seen = new Set<number>();
  const unique = (records: readonly GpRecord[]) =>
    records.flatMap((record) => {
      const row = toRow(record);
      if (!row || seen.has(row[1])) return [];
      seen.add(row[1]);
      return [row];
    });

  const named = [...unique(groups.stations), ...unique(groups["gps-ops"]), ...unique(groups.visual)];
  named.sort((a, b) => Number(b[1] === ISS_ID) - Number(a[1] === ISS_ID));
  const kept = named.slice(0, target);
  // In catalog order an even stride covers every launch, old shells and new.
  const starlink = unique(groups.starlink).sort((a, b) => a[1] - b[1]);
  return [...kept, ...spreadOrder(sampleEvenly(starlink, target - kept.length))];
}
