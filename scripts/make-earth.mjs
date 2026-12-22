// Builds public/orbit/earth.webp, the globe's surface map (/orbit).
// Usage: node scripts/make-earth.mjs <path-to-equirectangular-image>
//
// Source: NASA's Blue Marble, public domain.
// https://svs.gsfc.nasa.gov/2915 (bluemarble-2048.png)
//
// The page draws the Earth in the site's two theme colors and dithers it, so
// color would be thrown away. This keeps one channel: how much a point should
// stand out from the ocean, with some relief left in the land.
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const src = process.argv[2];
if (!src) {
  console.error("Usage: node scripts/make-earth.mjs <image>");
  process.exit(1);
}

const WIDTH = 1024;
const HEIGHT = 512;

const { data } = await sharp(src)
  .removeAlpha()
  .toColorspace("srgb")
  .resize(WIDTH, HEIGHT, { fit: "fill" })
  .raw()
  .toBuffer({ resolveWithObject: true });

const clamp01 = (n) => Math.min(Math.max(n, 0), 1);
const gray = Buffer.alloc(WIDTH * HEIGHT);
for (let i = 0; i < gray.length; i += 1) {
  const r = data[i * 3] / 255;
  const g = data[i * 3 + 1] / 255;
  const b = data[i * 3 + 2] / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Ocean is the only thing on the map much bluer than it is red. Ice is
  // slightly blue too, but bright.
  const land = clamp01((r - b + 0.1) / 0.1 + clamp01((luminance - 0.45) * 5));
  gray[i] = Math.round(255 * (land * (0.45 + 0.55 * clamp01(luminance * 1.25)) + (1 - land) * luminance * 0.35));
}

const out = path.resolve("public/orbit");
await mkdir(out, { recursive: true });
const info = await sharp(gray, { raw: { width: WIDTH, height: HEIGHT, channels: 1 } })
  .webp({ quality: 70 })
  .toFile(path.join(out, "earth.webp"));
console.log(`public/orbit/earth.webp ${info.width}x${info.height} ${(info.size / 1024).toFixed(1)} kB`);
