import { BasicPipeline } from "@vibrant/core";
import { DefaultGenerator } from "@vibrant/generator-default";
import { MMCQ } from "@vibrant/quantizer-mmcq";
import sharp from "sharp";

/**
 * Same stages and defaults as `node-vibrant/node`. That package decodes images
 * with an abandoned jimp release that pins a vulnerable `file-type`, so the
 * pipeline is assembled here and sharp does the decoding instead.
 */
const pipeline = new BasicPipeline().filter
  .register(
    "default",
    // Drop mostly transparent and near-white pixels.
    (r, g, b, a) => a >= 125 && !(r > 250 && g > 250 && b > 250),
  )
  .quantizer.register("mmcq", MMCQ)
  .generator.register("default", DefaultGenerator);

const COLOR_COUNT = 64;

/** Images are sampled at 1/5 scale, node-vibrant's default quality. */
const BLOCK = 5;

/**
 * Shrinks RGBA pixels by averaging each BLOCK x BLOCK square. Done by hand
 * because the quantizer is sensitive to resampling: sharp's resize kernels
 * visibly shift the palette, while a plain average matches node-vibrant.
 */
const downsample = (data: Buffer, width: number, height: number) => {
  const outWidth = Math.max(1, Math.floor(width / BLOCK));
  const outHeight = Math.max(1, Math.floor(height / BLOCK));
  const out = Buffer.alloc(outWidth * outHeight * 4);

  for (let outY = 0; outY < outHeight; outY++) {
    for (let outX = 0; outX < outWidth; outX++) {
      const left = outX * BLOCK;
      const top = outY * BLOCK;
      const right = Math.min(left + BLOCK, width);
      const bottom = Math.min(top + BLOCK, height);
      const count = (right - left) * (bottom - top);

      for (let channel = 0; channel < 4; channel++) {
        let sum = 0;
        for (let y = top; y < bottom; y++) {
          for (let x = left; x < right; x++) {
            sum += data[(y * width + x) * 4 + channel];
          }
        }
        out[(outY * outWidth + outX) * 4 + channel] = Math.round(sum / count);
      }
    }
  }
  return { data: out, width: outWidth, height: outHeight };
};

/**
 * Fetches an image and extracts its color palette. Rejects if the image can't
 * be fetched or decoded. Callers must check the URL's host first.
 */
export const getPalette = async (imageUrl: string) => {
  const res = await fetch(imageUrl);
  if (!res.ok) throw new Error(`Failed to fetch ${imageUrl}`);

  const { data, info } = await sharp(Buffer.from(await res.arrayBuffer()))
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { palettes } = await pipeline.process(
    downsample(data, info.width, info.height),
    {
      filters: ["default"],
      quantizer: { name: "mmcq", options: { colorCount: COLOR_COUNT } },
      generators: ["default"],
    },
  );
  return palettes.default;
};
