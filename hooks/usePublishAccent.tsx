import { useEffect } from "react";
import type { PaletteColors } from "lib/nowPlayingFetcher";

/**
 * Tints the site with the playing album's color: writes it to <html> as
 * --now-playing-accent (see styles/globals.css), and takes it off again when
 * the music stops or the caller unmounts, so the tint doesn't follow the
 * visitor onto pages that don't show it. Pass nothing while nothing plays.
 */
export default function usePublishAccent(palette: PaletteColors | null | undefined) {
  const accent = palette?.vibrant || palette?.muted;
  useEffect(() => {
    if (!accent) return;
    const root = document.documentElement;
    root.style.setProperty("--now-playing-accent", accent);
    // Unregistered twin for stylesheet var() use; clearing it falls back
    // to the site's default accent in globals.css.
    root.style.setProperty("--accent-ui", accent);
    return () => {
      root.style.removeProperty("--now-playing-accent");
      root.style.removeProperty("--accent-ui");
    };
  }, [accent]);
}
