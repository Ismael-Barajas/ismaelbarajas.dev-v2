/** Blends a hex color toward white. weight 0 = unchanged, 1 = white. */
export const mixWithWhite = (hex: string, weight: number): string => {
  const n = parseInt(hex.replace("#", ""), 16);
  const r = Math.round(((n >> 16) & 0xff) * (1 - weight) + 255 * weight);
  const g = Math.round(((n >> 8) & 0xff) * (1 - weight) + 255 * weight);
  const b = Math.round((n & 0xff) * (1 - weight) + 255 * weight);
  return `rgb(${r},${g},${b})`;
};

/** `#rrggbb` or `rgb(r, g, b)` as 0-1 channels, for a shader; mid gray for anything else. */
export function parseColor(color: string): [number, number, number] {
  const hex = color.match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
  if (hex) {
    return [
      parseInt(hex[1], 16) / 255,
      parseInt(hex[2], 16) / 255,
      parseInt(hex[3], 16) / 255,
    ];
  }
  const rgb = color.match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/);
  if (rgb) {
    return [
      parseInt(rgb[1]) / 255,
      parseInt(rgb[2]) / 255,
      parseInt(rgb[3]) / 255,
    ];
  }
  return [0.533, 0.533, 0.533];
}
