import { eciToEcf, eciToGeodetic, gstime, propagate } from "satellite.js";
import { SphereGeometry } from "three";
import { describe, expect, it } from "vitest";
import {
  EARTH_RADIUS_KM,
  STEP_MS,
  Clock,
  FAST,
  Track,
  altitudeKm,
  ecfToScene,
  isBehindEarth,
  scenePosition,
  toSatrec,
} from "lib/orbit/positions";
import type { SatelliteRow } from "lib/orbit/satellites";
import snapshot from "lib/orbit/snapshot.json";

const rows = snapshot.satellites as unknown as SatelliteRow[];
const at = new Date(snapshot.fetchedAt);
const DEG = 180 / Math.PI;

/** Unit vector in the scene for a latitude and longitude in degrees. */
const place = (lat: number, lon: number) =>
  ecfToScene({
    x: EARTH_RADIUS_KM * Math.cos(lat / DEG) * Math.cos(lon / DEG),
    y: EARTH_RADIUS_KM * Math.cos(lat / DEG) * Math.sin(lon / DEG),
    z: EARTH_RADIUS_KM * Math.sin(lat / DEG),
  });

const GEO: SatelliteRow = ["GEO", 100001, "2026-12-21T00:00:00", 1.00273791, 0, 0, 0, 0, 0, 0];

describe("ecfToScene", () => {
  it("is Y-up, in Earth radii", () => {
    const close = (p: object, [x, y, z]: number[]) => {
      const v = p as { x: number; y: number; z: number };
      expect(v.x).toBeCloseTo(x);
      expect(v.y).toBeCloseTo(y);
      expect(v.z).toBeCloseTo(z);
    };
    close(place(90, 0), [0, 1, 0]);
    close(place(0, 0), [1, 0, 0]);
    close(place(0, 90), [0, 0, -1]);
  });

  it("puts a place where SphereGeometry draws it on an equirectangular map", () => {
    const sphere = new SphereGeometry(1, 36, 18);
    const { position, uv } = sphere.attributes;
    for (let i = 0; i < position.count; i += 1) {
      const lat = position.getY(i) === 1 ? 90 : uv.getY(i) * 180 - 90;
      const p = place(lat, uv.getX(i) * 360 - 180);
      // Pole vertices share a point whatever their longitude.
      expect(p.x).toBeCloseTo(position.getX(i), 5);
      expect(p.y).toBeCloseTo(position.getY(i), 5);
      expect(p.z).toBeCloseTo(position.getZ(i), 5);
    }
  });
});

describe("scenePosition", () => {
  it("agrees with the library's own latitude and longitude for the ISS", () => {
    const satrec = toSatrec(rows[0])!;
    for (let minutes = 0; minutes < 90; minutes += 15) {
      const date = new Date(at.getTime() + minutes * 60_000);
      const p = scenePosition(satrec, date)!;
      const geo = eciToGeodetic(propagate(satrec, date)!.position, gstime(date));
      const lon = Math.atan2(-p.z, p.x) * DEG;
      const lat = Math.asin(p.y / Math.hypot(p.x, p.y, p.z)) * DEG;
      expect(Math.cos(lon / DEG - geo.longitude)).toBeCloseTo(1, 6);
      // Geocentric and geodetic latitude differ by up to 0.2 degrees.
      expect(Math.abs(lat - geo.latitude * DEG)).toBeLessThan(0.21);
      expect(altitudeKm(p)).toBeGreaterThan(380);
      expect(altitudeKm(p)).toBeLessThan(450);
    }
  });

  it("holds a geostationary satellite still over the ground", () => {
    const satrec = toSatrec(GEO)!;
    const start = scenePosition(satrec, new Date("2026-12-21T00:00:00Z"))!;
    const later = scenePosition(satrec, new Date("2026-12-21T09:00:00Z"))!;
    expect(altitudeKm(start)).toBeGreaterThan(35_700);
    expect(altitudeKm(start)).toBeLessThan(35_900);
    expect(Math.hypot(start.x - later.x, start.y - later.y, start.z - later.z)).toBeLessThan(0.05);
  });

  it("uses real altitude: distance is what SGP4 says, over 6371", () => {
    const gps = rows.find((r) => r[0].startsWith("GPS"))!;
    const satrec = toSatrec(gps)!;
    const ecf = eciToEcf(propagate(satrec, at)!.position, gstime(at));
    const p = scenePosition(satrec, at)!;
    expect(Math.hypot(p.x, p.y, p.z)).toBeCloseTo(Math.hypot(ecf.x, ecf.y, ecf.z) / 6371, 9);
    expect(altitudeKm(p)).toBeGreaterThan(19_000);
  });

  it("places nearly everything in the snapshot, above ground", () => {
    const placed = rows.filter((r) => {
      const satrec = toSatrec(r);
      return satrec && scenePosition(satrec, at);
    });
    expect(placed.length).toBeGreaterThan(rows.length * 0.98);
  });
});

describe("Track", () => {
  const DECAYED: SatelliteRow = [
    "GONE", 100002, "2020-01-01T00:00:00", 16.4, 0.001, 51, 0, 0, 0, 0.01,
  ];
  const BROKEN: SatelliteRow = ["BROKEN", 100003, "2026-12-21T00:00:00", 15, 1.5, 51, 0, 0, 0, 0];

  it("skips satellites that fail to propagate and keeps the rest", () => {
    const track = new Track([rows[0], DECAYED, BROKEN, rows[1]]);
    const mix = track.advance(at.getTime());
    expect(track.count).toBe(4);
    expect(track.at(0, mix)).not.toBeNull();
    expect(track.at(1, mix)).toBeNull();
    expect(track.at(2, mix)).toBeNull();
    expect(track.at(3, mix)).not.toBeNull();
    expect([...track.from, ...track.to].every(Number.isFinite)).toBe(true);
  });

  it("propagates once per step and interpolates in between", () => {
    const track = new Track([rows[0]]);
    const t0 = at.getTime();
    expect(track.advance(t0)).toBe(0);
    expect(track.version).toBe(1);
    for (let ms = 16; ms < STEP_MS; ms += 16) track.advance(t0 + ms);
    expect(track.version).toBe(1);
    expect(track.advance(t0 + 500)).toBe(0.5);

    const real = scenePosition(toSatrec(rows[0])!, new Date(t0 + 500))!;
    const drawn = track.at(0, 0.5)!;
    const offKm = Math.hypot(real.x - drawn.x, real.y - drawn.y, real.z - drawn.z) * EARTH_RADIUS_KM;
    expect(offKm).toBeLessThan(0.01);
  });

  it("carries on without a jump into the next step", () => {
    const track = new Track([rows[0]]);
    const t0 = at.getTime();
    track.advance(t0);
    const before = track.at(0, 1)!;
    expect(track.advance(t0 + STEP_MS)).toBe(0);
    expect(track.version).toBe(2);
    expect(track.at(0, 0)).toEqual(before);
  });

  it("catches up after a gap or a clock change", () => {
    const track = new Track([rows[0]]);
    const t0 = at.getTime();
    track.advance(t0);
    for (const t of [t0 + 600_000, t0 - 600_000]) {
      expect(track.advance(t)).toBe(0);
      const real = scenePosition(toSatrec(rows[0])!, new Date(t))!;
      expect(track.at(0, 0)!.x).toBeCloseTo(real.x, 5);
    }
  });
});

describe("Track.speedKmh", () => {
  const BROKEN: SatelliteRow = ["BROKEN", 100003, "2026-12-21T00:00:00", 15, 1.5, 51, 0, 0, 0, 0];
  const track = new Track([rows[0], GEO, BROKEN]);

  it("is the orbital speed, not the speed over the ground", () => {
    track.advance(at.getTime());
    // The ISS does about 7.66 km/s.
    expect(track.speedKmh(0)! / 3600).toBeCloseTo(7.66, 1);
    // Geostationary satellites hang still over the ground, at 3.07 km/s.
    expect(track.speedKmh(1)! / 3600).toBeCloseTo(3.07, 1);
    expect(track.speedKmh(2)).toBeNull();
  });

  it("stays true when time is sped up", () => {
    track.advance(at.getTime(), FAST);
    expect(track.speedKmh(0)! / 3600).toBeCloseTo(7.66, 1);
  });
});

describe("sped-up time", () => {
  const t0 = at.getTime();

  it("follows the real clock at normal speed, and returns to it", () => {
    const clock = new Clock();
    expect(clock.tick(t0, 1)).toBe(t0);
    expect(clock.tick(t0 + 100, FAST)).toBe(t0 + 100 * FAST);
    expect(clock.tick(t0 + 200, FAST)).toBe(t0 + 200 * FAST);
    expect(clock.tick(t0 + 300, 1)).toBe(t0 + 300);
  });

  it("starts from now, and doesn't run on while the tab is hidden", () => {
    const clock = new Clock();
    expect(clock.tick(t0, FAST)).toBe(t0);
    expect(clock.tick(t0 + 3_600_000, FAST)).toBe(t0 + STEP_MS * FAST);
    // A clock set back doesn't rewind it.
    expect(clock.tick(t0, FAST)).toBe(t0 + STEP_MS * FAST);
  });

  it("still propagates about once a second", () => {
    const track = new Track([rows[0]]);
    const clock = new Clock();
    for (let ms = 0; ms < 10_000; ms += 16) track.advance(clock.tick(t0 + ms, FAST), FAST);
    expect(track.version).toBe(10);
  });

  it("keeps satellites on their orbits between steps", () => {
    const track = new Track([rows[0]]);
    const satrec = toSatrec(rows[0])!;
    track.advance(t0, FAST);
    for (const mix of [0.25, 0.5, 0.75]) {
      const real = scenePosition(satrec, new Date(t0 + STEP_MS * FAST * mix))!;
      const drawn = track.at(0, mix)!;
      expect(Math.abs(altitudeKm(drawn) - altitudeKm(real))).toBeLessThan(0.5);
      const offKm = Math.hypot(real.x - drawn.x, real.y - drawn.y, real.z - drawn.z) * EARTH_RADIUS_KM;
      expect(offKm).toBeLessThan(2);
    }
  });

  it("changes speed without a jump, and comes back to real positions", () => {
    const track = new Track([rows[0]]);
    track.advance(t0);
    const before = track.at(0, 0.5)!;
    expect(track.advance(t0 + 500, FAST)).toBe(0);
    expect(track.at(0, 0)!.x).toBeCloseTo(before.x, 5);
    track.advance(t0 + 40_000, FAST);
    expect(track.advance(t0 + 1_200)).toBe(0);
    expect(track.at(0, 0)!.x).toBeCloseTo(scenePosition(toSatrec(rows[0])!, new Date(t0 + 1_200))!.x, 5);
  });
});

describe("isBehindEarth", () => {
  const camera = { x: 0, y: 0, z: 4 };
  it("hides what the globe covers, and nothing else", () => {
    expect(isBehindEarth(camera, { x: 0, y: 0, z: -1.1 })).toBe(true);
    expect(isBehindEarth(camera, { x: 0, y: 0, z: 1.1 })).toBe(false);
    expect(isBehindEarth(camera, { x: 1.5, y: 0, z: -1 })).toBe(false);
    expect(isBehindEarth(camera, { x: 0, y: 0, z: 9 })).toBe(false);
  });
});
