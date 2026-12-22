import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { getPalette } from "lib/palette";

const URL = "https://i.scdn.co/image/cover";

/** Two flat halves: saturated red on the left, dark blue on the right. */
const cover = (format: "png" | "jpeg") =>
  sharp({ create: { width: 200, height: 200, channels: 3, background: "#e01020" } })
    .composite([
      {
        input: { create: { width: 100, height: 200, channels: 3, background: "#101850" } },
        left: 100,
        top: 0,
      },
    ])
    .toFormat(format)
    .toBuffer();

const respondWith = (body: BodyInit | null, status = 200) =>
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status })));

const rgbNear = (rgb: number[] | undefined, expected: number[]) =>
  rgb?.every((channel, i) => Math.abs(channel - expected[i]) <= 12);

describe("getPalette", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(["png", "jpeg"] as const)("extracts swatches from a real %s", async (format) => {
    respondWith(new Uint8Array(await cover(format)));
    const palette = await getPalette(URL);
    expect(rgbNear(palette.Vibrant?.rgb, [0xe0, 0x10, 0x20])).toBe(true);
    expect(rgbNear(palette.DarkVibrant?.rgb, [0x10, 0x18, 0x50])).toBe(true);
    expect(palette.Vibrant?.hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("handles an image smaller than one sampling block", async () => {
    const tiny = await sharp({
      create: { width: 2, height: 2, channels: 3, background: "#e01020" },
    })
      .png()
      .toBuffer();
    respondWith(new Uint8Array(tiny));
    const palette = await getPalette(URL);
    expect(rgbNear(palette.Vibrant?.rgb, [0xe0, 0x10, 0x20])).toBe(true);
  });

  it("rejects when the fetch fails", async () => {
    respondWith("nope", 404);
    await expect(getPalette(URL)).rejects.toThrow("Failed to fetch");
  });

  it("rejects when the body is not an image", async () => {
    respondWith("not an image");
    await expect(getPalette(URL)).rejects.toThrow();
  });
});
