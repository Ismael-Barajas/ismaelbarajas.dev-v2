import { useEffect, useRef, useSyncExternalStore } from "react";
import { useRouter } from "next/router";
import { abortCountdown } from "lib/orbit/launch";
import {
  COVER_MS,
  REVEAL_MS,
  cancelTransition,
  getServerState,
  getState,
  subscribe,
} from "lib/orbit/transition";
import { TERMINAL_ORANGE } from "lib/navLog";
import SatelliteGlyph from "./SatelliteGlyph";

/**
 * The dither that covers the trip to /orbit (lib/orbit/transition.ts). Drawn
 * on a small 2D canvas scaled up without smoothing, which gives the retro
 * effect's big pixels and Bayer pattern without a second WebGL context.
 */

/** CSS pixels per dither cell; twice the hero's, so it reads while moving. */
const CELL = 4;
/** How wide the ragged edge is, as a share of the way across. */
const EDGE = 0.45;

const BAYER = [
  0, 48, 12, 60, 3, 51, 15, 63, 32, 16, 44, 28, 35, 19, 47, 31, 8, 56, 4, 52, 11, 59, 7, 55, 40, 24,
  36, 20, 43, 27, 39, 23, 2, 50, 14, 62, 1, 49, 13, 61, 34, 18, 46, 30, 33, 17, 45, 29, 10, 58, 6,
  54, 9, 57, 5, 53, 42, 26, 38, 22, 41, 25, 37, 21,
].map((v) => v / 64);

const easeIn = (t: number) => t * t;
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const clamp01 = (n: number) => Math.min(Math.max(n, 0), 1);

/** A CSS color as RGBA bytes packed the way ImageData's buffer wants them. */
function packColor(ctx: CanvasRenderingContext2D, color: string): number {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  return new Uint32Array(ctx.getImageData(0, 0, 1, 1).data.buffer)[0];
}

const OrbitTransition = () => {
  const router = useRouter();
  const { phase, origin } = useSyncExternalStore(subscribe, getState, getServerState);
  const active = phase !== "idle";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glyphRef = useRef<HTMLDivElement>(null);

  // Anything that takes the visitor elsewhere ends the trip: a failed or
  // replaced navigation, and Back, which Next answers with a route of its own.
  useEffect(() => {
    const onStart = (url: string) => {
      if (!url.startsWith("/orbit")) cancelTransition();
      abortCountdown();
    };
    const onPop = () => {
      abortCountdown();
      cancelTransition();
    };
    router.events.on("routeChangeStart", onStart);
    router.events.on("routeChangeError", cancelTransition);
    window.addEventListener("popstate", onPop);
    return () => {
      router.events.off("routeChangeStart", onStart);
      router.events.off("routeChangeError", cancelTransition);
      window.removeEventListener("popstate", onPop);
    };
  }, [router.events]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d", { willReadFrequently: true });
    if (!active || !canvas || !ctx) return;

    const w = Math.ceil(window.innerWidth / CELL);
    const h = Math.ceil(window.innerHeight / CELL);
    canvas.width = w;
    canvas.height = h;
    const styles = getComputedStyle(document.documentElement);
    const ground = packColor(ctx, styles.getPropertyValue("--background").trim() || "#121212");
    const spark = packColor(
      ctx,
      styles.getPropertyValue("--now-playing-accent").trim() || TERMINAL_ORANGE,
    );
    const image = ctx.createImageData(w, h);
    const pixels = new Uint32Array(image.data.buffer);

    // Distance of each cell from the origin, 0 to 1 at the farthest corner.
    const ox = origin.x / CELL;
    const oy = origin.y / CELL;
    const reach = Math.hypot(Math.max(ox, w - ox), Math.max(oy, h - oy)) || 1;
    const distance = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) distance[y * w + x] = Math.hypot(x - ox, y - oy) / reach;
    }

    const draw = (covered: number) => {
      const front = covered * (1 + EDGE);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const i = y * w + x;
          const depth = (front - distance[i]) / EDGE;
          const threshold = BAYER[(y & 7) * 8 + (x & 7)];
          // The accent shows where the dither is still thickening.
          pixels[i] = depth <= threshold ? 0 : depth < threshold + 0.35 && depth < 1 ? spark : ground;
        }
      }
      ctx.putImageData(image, 0, 0);
    };

    let raf = 0;
    const tick = () => {
      const s = getState();
      const elapsed = performance.now() - s.since;
      if (s.phase === "cover") {
        const t = clamp01(elapsed / COVER_MS);
        draw(easeIn(t));
        if (glyphRef.current) {
          glyphRef.current.style.transform = `translate(-50%, -50%) scale(${1 + 22 * easeIn(t)})`;
        }
      } else {
        if (glyphRef.current) glyphRef.current.style.visibility = "hidden";
        if (s.phase === "hold") draw(1);
        else if (s.phase === "reveal") {
          draw(easeIn(s.from) * (1 - easeOut(clamp01(elapsed / (REVEAL_MS * s.from)))));
        }
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [active, origin]);

  // Zoom: if the hero is on screen, it rushes past the camera too.
  useEffect(() => {
    if (phase !== "cover") return;
    const hero = document.getElementById("hero");
    const box = hero?.getBoundingClientRect();
    if (!hero || !box || box.bottom < window.innerHeight / 2) return;
    const { overflowX } = document.body.style;
    // The hero grows past the window; don't let that make a scrollbar.
    document.body.style.overflowX = "hidden";
    hero.style.transformOrigin = `${origin.x - box.left}px ${origin.y - box.top}px`;
    const zoom = hero.animate([{ transform: "none" }, { transform: "scale(1.9)" }], {
      duration: COVER_MS,
      easing: "cubic-bezier(0.6, 0, 0.9, 0.5)",
    });
    return () => {
      zoom.cancel();
      hero.style.transformOrigin = "";
      document.body.style.overflowX = overflowX;
    };
  }, [phase, origin]);

  if (!active) return null;

  // Under the custom cursor (z-1000), over everything else. Never takes the
  // pointer, so even mid-trip it can't block the page.
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[80] overflow-hidden">
      <div
        ref={glyphRef}
        className="absolute"
        style={{
          left: origin.x,
          top: origin.y,
          color: "var(--now-playing-accent)",
          transform: "translate(-50%, -50%)",
        }}
      >
        <SatelliteGlyph className="block h-3 w-6" />
      </div>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full"
        style={{ imageRendering: "pixelated" }}
      />
    </div>
  );
};

export default OrbitTransition;
