import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { EffectComposer } from "@react-three/postprocessing";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import DemandTicker from "components/library/DemandTicker";
import RetroEffect from "components/library/RetroEffect";
import { useNowPlayingAccent, usePerformanceTier, useTheme } from "hooks";
import { parseColor } from "lib/color";
import { Clock, FAST, Track, altitudeKm, isBehindEarth } from "lib/orbit/positions";
import { EARTH_MAP } from "lib/orbit/launch";
import { ISS_ID, countForTier, type SatelliteRow } from "lib/orbit/satellites";
import { dprForTier, fpsForTier, type PerfTier } from "lib/perf";
import { probeFrameRate } from "lib/perfStore";
import { TERMINAL_ORANGE } from "lib/navLog";
import { PALETTES, World } from "./world";

/**
 * The /orbit globe. Loaded with next/dynamic from pages/orbit.tsx and
 * deliberately not exported from components/index.tsx, so three's controls
 * and satellite.js stay out of every other page.
 *
 * React only handles what changes rarely (tier, theme, accent). Positions
 * live in a Track (lib/orbit/positions.ts), and the labels over the canvas
 * are moved by writing to the DOM from the frame loop.
 */

const FOV = 45;
/** Camera distances in Earth radii. GPS orbits at 4.2. */
const START_DISTANCE = 3.3;
const MIN_DISTANCE = 1.7;
const MAX_DISTANCE = 13;
/** Where the visit starts: over Texas. */
const START = { lat: 24, lon: -98 };

/** How near the pointer has to be, in CSS pixels. */
const HOVER_RADIUS = 14;
const TAP_RADIUS = 26;
/** Half the size the ISS is drawn at. */
const ISS_REACH = 9;
/** A press that travels further than this is a drag, not a tap. */
const TAP_SLOP = 8;

const hasWebGL = (): boolean => {
  try {
    // three needs WebGL 2.
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
};

interface SceneProps {
  rows: readonly SatelliteRow[];
  tier: PerfTier;
  /** How fast time passes; 1 is live. */
  speed: number;
  /** The elements over the canvas, which the frame loop moves. */
  issLabelRef: RefObject<HTMLDivElement | null>;
  markerRef: RefObject<HTMLDivElement | null>;
  altitudeRef: RefObject<HTMLSpanElement | null>;
  speedRef: RefObject<HTMLSpanElement | null>;
  selected: number | null;
  onSelect: (index: number | null) => void;
  onReady: () => void;
}

function Scene({
  rows,
  tier,
  speed,
  issLabelRef,
  markerRef,
  altitudeRef,
  speedRef,
  selected,
  onSelect,
  onReady,
}: SceneProps) {
  const { camera, gl, size, invalidate } = useThree();
  const { resolvedTheme } = useTheme();
  const accent = useNowPlayingAccent();
  const still = tier === "low";

  const issIndex = rows.findIndex((r) => r[1] === ISS_ID);
  const { track, world } = useMemo(() => {
    const t = new Track(rows);
    return { track: t, world: new World(t, rows.findIndex((r) => r[1] === ISS_ID)) };
  }, [rows]);
  useEffect(() => () => world.dispose(), [world]);

  const [map, setMap] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let live = true;
    // A missing map isn't worth failing over: the globe is then all ocean.
    const done = (texture: THREE.Texture) => {
      if (live) setMap(texture);
      else texture.dispose();
    };
    new THREE.TextureLoader().load(
      EARTH_MAP,
      (texture) => {
        texture.anisotropy = 4;
        done(texture);
      },
      undefined,
      () => done(new THREE.Texture()),
    );
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => () => map?.dispose(), [map]);

  useEffect(() => {
    if (map) world.setMap(map);
    world.setColors(PALETTES[resolvedTheme], tint(accent ?? TERMINAL_ORANGE, resolvedTheme));
    invalidate();
  }, [world, map, resolvedTheme, accent, invalidate]);

  // --- Camera ---

  const controls = useRef<OrbitControls | null>(null);
  useEffect(() => {
    // Far enough back for the globe to fit across a phone held upright.
    const across = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * (size.width / size.height);
    const distance = Math.min(Math.max(START_DISTANCE, 1.25 / across), MAX_DISTANCE);
    camera.position.setFromSphericalCoords(
      distance,
      THREE.MathUtils.degToRad(90 - START.lat),
      THREE.MathUtils.degToRad(START.lon + 90),
    );
    camera.lookAt(0, 0, 0);
    invalidate();
    // Only where the visit starts; a resize keeps the visitor's view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  useEffect(() => {
    // The low tier is a still picture.
    if (still) return;
    const c = new OrbitControls(camera, gl.domElement);
    c.enablePan = false;
    c.enableDamping = true;
    c.dampingFactor = 0.06;
    c.rotateSpeed = 0.55;
    c.minDistance = MIN_DISTANCE;
    c.maxDistance = MAX_DISTANCE;
    c.autoRotateSpeed = 0.35;
    controls.current = c;
    return () => {
      controls.current = null;
      c.dispose();
    };
  }, [camera, gl, still]);

  // --- Frames ---

  const blend = useRef(0);
  const [clock] = useState(() => new Clock());
  const frozenAt = useRef<number | null>(null);
  const announced = useRef(false);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const scratch = useMemo(() => new THREE.Vector3(), []);

  /** Where a satellite is on the canvas, or null when it can't be seen. */
  const project = useCallback(
    (i: number) => {
      const p = track.at(i, blend.current);
      if (!p) return null;
      const s = scratch.set(p.x, p.y, p.z).project(camera);
      if (s.z > 1 || Math.abs(s.x) > 1 || Math.abs(s.y) > 1) return null;
      return {
        x: ((s.x + 1) / 2) * size.width,
        y: ((1 - s.y) / 2) * size.height,
        position: p,
      };
    },
    [track, scratch, camera, size],
  );

  const pick = useCallback(
    (x: number, y: number, radius: number): number | null => {
      let best: number | null = null;
      let bestDistance = radius;
      for (let i = 0; i < track.count; i += 1) {
        const at = project(i);
        if (!at) continue;
        // A later one has to be clearly nearer: the modules and ships docked
        // to the ISS share its position, and the ISS is first in the list.
        // The ISS is also drawn bigger, so it is that much easier to hit.
        const size = i === issIndex ? ISS_REACH : 0;
        const d = Math.hypot(at.x - x, at.y - y) - size + (best === null ? 0 : 1);
        if (d < bestDistance && !isBehindEarth(camera.position, at.position)) {
          best = i;
          bestDistance = d;
        }
      }
      return best;
    },
    [track, project, camera, issIndex],
  );

  const drawHud = useCallback(() => {
    const put = (el: HTMLElement | null, i: number | null) => {
      if (!el) return;
      const at = i === null || i < 0 ? null : project(i);
      const visible = at && !isBehindEarth(camera.position, at.position);
      el.style.visibility = visible ? "visible" : "hidden";
      if (!visible) return;
      el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
      // Near the right edge the text goes on the other side of the dot.
      el.toggleAttribute("data-flip", at.x > size.width - 200);
      if (i !== null && el === markerRef.current && altitudeRef.current && speedRef.current) {
        const km = Math.round(altitudeKm(at.position)).toLocaleString("en-US");
        altitudeRef.current.textContent = `${km} km up`;
        // To the nearest hundred, so the digits hold still.
        const kmh = Math.round((track.speedKmh(i) ?? 0) / 100) * 100;
        speedRef.current.textContent = kmh ? `${kmh.toLocaleString("en-US")} km/h` : "";
      }
    };
    put(issLabelRef.current, selected === issIndex ? null : issIndex);
    put(markerRef.current, selected);
  }, [track, project, camera, size, issLabelRef, markerRef, altitudeRef, speedRef, selected, issIndex]);

  // A selection can change without a frame following it (the low tier).
  useEffect(drawHud, [drawHud]);

  useFrame((_, delta) => {
    if (still) frozenAt.current ??= Date.now();
    else frozenAt.current = null;
    blend.current = track.advance(frozenAt.current ?? clock.tick(Date.now(), speed), speed);
    world.update(blend.current, gl.getPixelRatio());

    const c = controls.current;
    if (c) {
      // Holds still while a satellite is being read, and at speed, where the
      // satellites are what should be seen moving.
      c.autoRotate = selected === null && speed === 1;
      c.update(delta);
      camera.updateMatrixWorld();
    }
    // The pointer can rest while satellites pass under it.
    if (pointer.current) {
      const next = pick(pointer.current.x, pointer.current.y, HOVER_RADIUS);
      if (next !== selected) onSelect(next);
    }
    drawHud();

    if (map && !announced.current) {
      announced.current = true;
      // This runs before the frame is drawn; by the next one it is on screen.
      requestAnimationFrame(onReady);
    }
  });

  // --- Pointer ---

  useEffect(() => {
    const el = gl.domElement;
    let press: { x: number; y: number } | null = null;
    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onMove = (e: PointerEvent) => {
      // Touch selects by tapping, and a drag shouldn't pick things up.
      if (e.pointerType === "touch" || e.buttons) {
        pointer.current = null;
        return;
      }
      pointer.current = local(e);
      if (still) onSelect(pick(pointer.current.x, pointer.current.y, HOVER_RADIUS));
    };
    const onDown = (e: PointerEvent) => {
      press = e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
    };
    const onUp = (e: PointerEvent) => {
      if (!press || e.pointerType !== "touch") return;
      const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y);
      press = null;
      if (moved > TAP_SLOP) return;
      const at = local(e);
      onSelect(pick(at.x, at.y, TAP_RADIUS));
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      pointer.current = null;
      onSelect(null);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointerleave", onLeave);
    };
  }, [gl, pick, still, onSelect]);

  return (
    <>
      <primitive object={world.background} attach="background" />
      <primitive object={world.group} />
      <EffectComposer multisampling={0}>
        <RetroEffect colorNum={15} pixelSize={2} />
      </EffectComposer>
    </>
  );
}

/**
 * The accent as the globe's shader needs it. The effect's output is encoded to
 * sRGB, so this goes in linear, plus the 0.2 the effect takes off. Deepened on
 * light, where a pale album color would vanish.
 */
function tint(color: string, theme: "dark" | "light"): [number, number, number] {
  const { r, g, b } = new THREE.Color().setRGB(...parseColor(color), THREE.SRGBColorSpace);
  const strength = theme === "dark" ? 1.1 : 0.55;
  return [r * strength + 0.2, g * strength + 0.2, b * strength + 0.2];
}

/** three throws if the context can't be created after all. */
class RenderBoundary extends Component<
  { fallback: ReactNode; onError: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const Fallback = ({ onShown }: { onShown: () => void }) => {
  useEffect(onShown, [onShown]);
  return (
    <div className="flex h-full items-center justify-center px-6 text-center">
      <p className="max-w-sm text-sm text-gray-600 dark:text-gray-400">
        The globe needs WebGL, and this browser can&apos;t run it right now. Turning on hardware
        acceleration usually fixes that.
      </p>
    </div>
  );
};

const LABEL =
  "absolute whitespace-nowrap font-mono text-[11px] leading-tight [text-shadow:0_0_4px_var(--background),0_0_2px_var(--background)]";

interface Props {
  satellites: SatelliteRow[];
  /** Something is on screen: the first frame, or the fallback. */
  onReady: () => void;
}

export default function Globe({ satellites, onReady }: Props) {
  const { tier } = usePerformanceTier();
  // Client-only component (ssr: false), so this can look at the browser.
  const [supported] = useState(hasWebGL);
  const [visible, setVisible] = useState(() => !document.hidden);
  const [selected, setSelected] = useState<number | null>(null);
  const [fast, setFast] = useState(false);
  // The low tier is a still picture, so it has no speed to change.
  const speed = fast && tier !== "low" ? FAST : 1;

  const count = countForTier(tier, satellites.length);
  const rows = useMemo(() => satellites.slice(0, count), [satellites, count]);
  // Switching to the reduced tier can drop the one that was selected.
  if (selected !== null && selected >= rows.length) setSelected(null);

  const issLabelRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLDivElement>(null);
  const altitudeRef = useRef<HTMLSpanElement>(null);
  const speedRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const onChange = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  useEffect(() => {
    if (supported) probeFrameRate();
  }, [supported]);

  const fallback = <Fallback onShown={onReady} />;
  if (!supported) return fallback;

  const frameloop = !visible ? "never" : tier === "full" ? "always" : "demand";
  const name = selected === null ? "" : rows[selected]?.[0];

  return (
    <RenderBoundary fallback={fallback} onError={onReady}>
      <div
        role="img"
        aria-label={`Globe with ${rows.length} satellites ${
          speed === 1 ? "drawn where they are right now" : `moving at ${FAST} times their real speed`
        }`}
        className="absolute inset-0"
      >
        <Canvas
          camera={{ fov: FOV, near: 0.05, far: 60 }}
          // The hero's resolution on full, so its pixels are the same size.
          dpr={tier === "full" ? 1 : dprForTier(tier, 1)}
          frameloop={frameloop}
          gl={{ antialias: false }}
          // The canvas never scrolls. Left on, any scrolling on the page puts
          // off the first frame, and the terminal's log scrolls on arrival.
          resize={{ scroll: false, debounce: 0 }}
        >
          {frameloop === "demand" && <DemandTicker fps={fpsForTier(tier)} />}
          <Scene
            rows={rows}
            tier={tier}
            speed={speed}
            issLabelRef={issLabelRef}
            markerRef={markerRef}
            altitudeRef={altitudeRef}
            speedRef={speedRef}
            selected={selected}
            onSelect={setSelected}
            onReady={onReady}
          />
        </Canvas>
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div ref={issLabelRef} className="group absolute left-0 top-0" style={{ visibility: "hidden" }}>
          <span
            className={`${LABEL} -top-1.5 left-4 font-semibold text-text group-data-flip:left-auto group-data-flip:right-4`}
          >
            ISS
          </span>
        </div>
        <div ref={markerRef} className="group absolute left-0 top-0" style={{ visibility: "hidden" }}>
          <span className="absolute -left-3 -top-3 h-6 w-6 rounded-full border-2 border-text" />
          <span
            className={`${LABEL} -top-3.5 left-5 rounded bg-background/80 px-1 py-0.5 text-text group-data-flip:left-auto group-data-flip:right-5 group-data-flip:text-right`}
          >
            <span className="font-semibold">{name}</span>
            <br />
            <span ref={altitudeRef} />
            <br />
            <span ref={speedRef} />
          </span>
        </div>
      </div>
      {tier !== "low" && (
        <button
          type="button"
          aria-pressed={fast}
          aria-label={`${FAST}× speed`}
          title={fast ? "Back to right now" : "Speed up time"}
          onClick={() => setFast(!fast)}
          className="group absolute right-1 top-16 z-10 flex h-11 min-w-11 items-center justify-center px-3 font-mono text-[11px] text-gray-600 outline-none hover:text-text focus-visible:text-text dark:text-gray-400 dark:hover:text-text"
        >
          <span className="rounded border border-current/40 px-2 py-0.5 ring-text transition-colors group-focus-visible:ring-2 group-aria-pressed:border-text group-aria-pressed:bg-text group-aria-pressed:text-background">
            {FAST}×
          </span>
        </button>
      )}
      <p role="status" className="sr-only">
        {name}
      </p>
    </RenderBoundary>
  );
}
