/** Blends a hex color toward white. weight 0 = unchanged, 1 = white. */
export const mixWithWhite = (hex: string, weight: number): string => {
  const n = parseInt(hex.replace("#", ""), 16);
  const r = Math.round(((n >> 16) & 0xff) * (1 - weight) + 255 * weight);
  const g = Math.round(((n >> 8) & 0xff) * (1 - weight) + 255 * weight);
  const b = Math.round((n & 0xff) * (1 - weight) + 255 * weight);
  return `rgb(${r},${g},${b})`;
};
