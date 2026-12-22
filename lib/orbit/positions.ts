/**
 * Where the satellites are, in the globe's coordinates.
 *
 * The scene is Earth-fixed: the globe mesh never turns, the camera does. One
 * unit is one Earth radius, Y is north, and longitude 0 is +X, which is where
 * SphereGeometry puts the middle of an equirectangular texture.
 */
import { eciToEcf, gstime, json2satrec, propagate, type SatRec } from "satellite.js";
import type { SatelliteRow } from "./satellites";

export const EARTH_RADIUS_KM = 6371;

/** How often positions are propagated; the shader interpolates in between. */
export const STEP_MS = 1000;

/** What the speed-up button multiplies time by: the ISS goes around in 90 s. */
export const FAST = 60;

/**
 * The time the satellites are drawn at. That is now, until time is sped up;
 * back at normal speed it is now again.
 */
export class Clock {
  private time = NaN;
  private last = NaN;

  /** Call once per frame. Stands still over gaps, such as a hidden tab. */
  tick(realMs: number, speed: number): number {
    const passed = Math.min(Math.max(realMs - this.last, 0), STEP_MS);
    this.time = speed === 1 || Number.isNaN(this.time) ? realMs : this.time + passed * speed;
    this.last = realMs;
    return this.time;
  }
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A row as the OMM object json2satrec reads. */
export function toSatrec(row: SatelliteRow): SatRec | null {
  const [name, id, epoch, meanMotion, eccentricity, inclination, raan, argPerigee, meanAnomaly, bstar] =
    row;
  try {
    const satrec = json2satrec({
      OBJECT_NAME: name,
      OBJECT_ID: "",
      EPOCH: epoch,
      MEAN_MOTION: meanMotion,
      ECCENTRICITY: eccentricity,
      INCLINATION: inclination,
      RA_OF_ASC_NODE: raan,
      ARG_OF_PERICENTER: argPerigee,
      MEAN_ANOMALY: meanAnomaly,
      EPHEMERIS_TYPE: 0,
      CLASSIFICATION_TYPE: "U",
      NORAD_CAT_ID: id,
      ELEMENT_SET_NO: 0,
      REV_AT_EPOCH: 0,
      BSTAR: bstar,
      // Copied onto the record but never read by SGP4; see SatelliteRow.
      MEAN_MOTION_DOT: 0,
      MEAN_MOTION_DDOT: 0,
    });
    return satrec.error ? null : satrec;
  } catch {
    return null;
  }
}

/**
 * Earth-fixed kilometers (X through longitude 0, Y through 90°E, Z north) to
 * the scene. Three is Y-up, so north goes to Y; negating the old Y keeps the
 * system right-handed, which keeps east to the east.
 */
export const ecfToScene = (ecf: Vec3): Vec3 => ({
  x: ecf.x / EARTH_RADIUS_KM,
  y: ecf.z / EARTH_RADIUS_KM,
  z: -ecf.y / EARTH_RADIUS_KM,
});

/** Scene position at `date`, or null if SGP4 can't place the satellite. */
export function scenePosition(satrec: SatRec, date: Date, gmst = gstime(date)): Vec3 | null {
  const state = propagate(satrec, date);
  if (!state) return null;
  const p = ecfToScene(eciToEcf(state.position, gmst));
  const radius = Math.hypot(p.x, p.y, p.z);
  // A decayed satellite can propagate to a point underground, or to NaN.
  return radius > 1 ? p : null;
}

/** Height above the 6371 km sphere the globe is drawn as. */
export const altitudeKm = (p: Vec3): number =>
  (Math.hypot(p.x, p.y, p.z) - 1) * EARTH_RADIUS_KM;

/** Whether the globe hides `p` from a camera at `from`. */
export function isBehindEarth(from: Vec3, p: Vec3): boolean {
  const d = { x: p.x - from.x, y: p.y - from.y, z: p.z - from.z };
  const a = d.x * d.x + d.y * d.y + d.z * d.z;
  const b = from.x * d.x + from.y * d.y + from.z * d.z;
  const c = from.x * from.x + from.y * from.y + from.z * from.z - 1;
  const disc = b * b - a * c;
  if (disc <= 0) return false;
  const hit = (-b - Math.sqrt(disc)) / a;
  return hit > 0 && hit < 1;
}

/**
 * Two propagated moments and the way between them. `from` and `to` are flat
 * xyz arrays the globe hands to the GPU as they are; a satellite SGP4 can't
 * place is 0,0,0 in both, which the shader and `at` treat as absent.
 */
export class Track {
  from: Float32Array;
  to: Float32Array;
  /** Bumped whenever `from` and `to` change, so the globe knows to re-upload. */
  version = 0;
  private fromMs = NaN;
  private stepMs = STEP_MS;
  private readonly satrecs: Array<SatRec | null>;

  constructor(rows: readonly SatelliteRow[]) {
    this.satrecs = rows.map(toSatrec);
    this.from = new Float32Array(rows.length * 3);
    this.to = new Float32Array(rows.length * 3);
  }

  get count(): number {
    return this.satrecs.length;
  }

  private fill(out: Float32Array, ms: number) {
    const date = new Date(ms);
    const gmst = gstime(date);
    this.satrecs.forEach((satrec, i) => {
      const p = satrec && scenePosition(satrec, date, gmst);
      out[i * 3] = p ? p.x : 0;
      out[i * 3 + 1] = p ? p.y : 0;
      out[i * 3 + 2] = p ? p.z : 0;
    });
  }

  /**
   * Brings the track up to `nowMs` and returns how far between the two
   * moments that is, 0 to 1. Cheap on most calls: SGP4 runs when a step has
   * passed, for one moment, or for both after a gap (a hidden tab) or a
   * change of speed. Steps stretch with `speed`, so it runs no more often.
   */
  advance(nowMs: number, speed = 1): number {
    const step = STEP_MS * speed;
    const elapsed = nowMs - this.fromMs;
    if (step !== this.stepMs || !(elapsed >= 0 && elapsed < step * 2)) {
      this.stepMs = step;
      this.fromMs = nowMs;
      this.fill(this.from, nowMs);
      this.fill(this.to, nowMs + step);
      this.version += 1;
    } else if (elapsed >= step) {
      this.fromMs += step;
      [this.from, this.to] = [this.to, this.from];
      this.fill(this.to, this.fromMs + step);
      this.version += 1;
    }
    return (nowMs - this.fromMs) / step;
  }

  /**
   * How fast one satellite is going around the Earth, in km/h, or null if
   * SGP4 can't say. Its true speed, whatever speed time is drawn at.
   */
  speedKmh(i: number): number | null {
    const satrec = this.satrecs[i];
    const v = satrec && propagate(satrec, new Date(this.fromMs))?.velocity;
    return v ? Math.hypot(v.x, v.y, v.z) * 3600 : null;
  }

  /** One satellite's position, the same way the shader interpolates it. */
  at(i: number, mix: number): Vec3 | null {
    const { from, to } = this;
    const k = i * 3;
    const absent = (a: Float32Array) => a[k] === 0 && a[k + 1] === 0 && a[k + 2] === 0;
    if (absent(from) || absent(to)) return null;
    const x = from[k] + (to[k] - from[k]) * mix;
    const y = from[k + 1] + (to[k + 1] - from[k + 1]) * mix;
    const z = from[k + 2] + (to[k + 2] - from[k + 2]) * mix;
    // A straight line cuts inside the orbit, by kilometers when time is sped
    // up, so the height is interpolated by itself.
    const r0 = Math.hypot(from[k], from[k + 1], from[k + 2]);
    const r1 = Math.hypot(to[k], to[k + 1], to[k + 2]);
    const fit = (r0 + (r1 - r0) * mix) / Math.hypot(x, y, z);
    return { x: x * fit, y: y * fit, z: z * fit };
  }
}
