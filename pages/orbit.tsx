import { useMemo } from "react";
import type { GetStaticProps, NextPage } from "next";
import dynamic from "next/dynamic";
import Head from "next/head";
import Link from "next/link";
import { useNowPlaying, usePublishAccent } from "hooks";
import type { OrbitData } from "lib/orbit/satellites";
import { arrive } from "lib/orbit/transition";

/**
 * Hidden page: nothing on the site links here. It is reached by catching the
 * satellite in the hero (components/orbit/DriftingSatellite.tsx) or with the
 * terminal's `orbit` and `launch` commands.
 */

/** three's controls and satellite.js only download for this page. */
const Globe = dynamic(() => import("components/orbit/Globe"), { ssr: false });

export const getStaticProps: GetStaticProps<OrbitData> = async ({ revalidateReason }) => {
  // Server-only import keeps the snapshot and Redis out of the client bundle.
  const { REVALIDATE_SECONDS, loadOrbitData } = await import("lib/orbit/load");
  return {
    // Throws when a revalidation fails, which keeps the last good page up.
    props: await loadOrbitData({ building: revalidateReason === "build" }),
    revalidate: REVALIDATE_SECONDS,
  };
};

const CREDIT_LINK =
  "pointer-events-auto underline decoration-current/40 underline-offset-2 hover:text-text focus-visible:text-text outline-none focus-visible:ring-2 ring-text rounded-sm";

const Orbit: NextPage<OrbitData> = ({ satellites, fetchedAt }) => {
  // The satellites wear the playing album's color, so this page publishes it
  // the way the Now Playing card does on the pages that have one.
  const { data: song } = useNowPlaying();
  usePublishAccent(song?.isPlaying ? song.palette : undefined);

  // UTC, so the server and every browser print the same day.
  const day = useMemo(
    () =>
      new Date(fetchedAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }),
    [fetchedAt],
  );

  return (
    <div className="fixed inset-0 z-0 bg-background transition-colors duration-700">
      <Head>
        <title>Orbit · Ismael Barajas</title>
        <meta name="robots" content="noindex,nofollow" />
      </Head>
      <h1 className="sr-only">Satellites in orbit right now</h1>
      <Globe satellites={satellites} onReady={arrive} />
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-4 p-4">
        <Link
          href="/"
          prefetch={false}
          className="pointer-events-auto -m-1 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 font-mono text-xs text-gray-600 outline-none ring-text transition-colors hover:text-text focus-visible:text-text focus-visible:ring-2 dark:text-gray-400 dark:hover:text-text"
        >
          <span aria-hidden="true">←</span> Back home
        </Link>
        <p className="pt-2.5 text-right font-mono text-[11px] leading-relaxed text-gray-600 dark:text-gray-400">
          Orbits from{" "}
          <a href="https://celestrak.org" target="_blank" rel="noopener noreferrer" className={CREDIT_LINK}>
            CelesTrak
          </a>
          , {day}
          <br />
          Earth from{" "}
          <a
            href="https://svs.gsfc.nasa.gov/2915"
            target="_blank"
            rel="noopener noreferrer"
            className={CREDIT_LINK}
          >
            NASA
          </a>
        </p>
      </div>
    </div>
  );
};

export default Orbit;
