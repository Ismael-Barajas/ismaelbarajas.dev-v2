/**
 * Rewrites lib/orbit/snapshot.json, the satellites /orbit falls back on.
 *
 *   npm run orbit:snapshot                 download from CelesTrak
 *   npm run orbit:snapshot -- --from dir   use dir/<group>.json saved earlier
 *
 * CelesTrak allows one download per update (every two hours) and answers a
 * repeat with a 403. If that happens, wait; don't run this again to retry.
 */
import { readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fetchCatalog } from "../lib/orbit/load";
import { GROUPS, buildCatalog, type GpRecord, type Group, type OrbitData } from "../lib/orbit/satellites";

function readSaved(dir: string): OrbitData {
  const groups = {} as Record<Group, GpRecord[]>;
  let savedAt = Infinity;
  for (const group of GROUPS) {
    const file = path.join(dir, `${group}.json`);
    groups[group] = JSON.parse(readFileSync(file, "utf8"));
    savedAt = Math.min(savedAt, statSync(file).mtimeMs);
  }
  return { satellites: buildCatalog(groups), fetchedAt: new Date(savedAt).toISOString() };
}

async function main() {
  const at = process.argv.indexOf("--from");
  const data = at === -1 ? await fetchCatalog() : readSaved(process.argv[at + 1]);
  // One satellite per line, so a refresh diffs readably.
  const rows = data.satellites.map((row) => `    ${JSON.stringify(row)}`).join(",\n");
  const json = `{\n  "fetchedAt": ${JSON.stringify(data.fetchedAt)},\n  "satellites": [\n${rows}\n  ]\n}\n`;
  const out = path.resolve("lib/orbit/snapshot.json");
  writeFileSync(out, json);
  const kb = (JSON.stringify(data).length / 1024).toFixed(1);
  console.log(`${data.satellites.length} satellites, ${kb} kB as page data -> ${out}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
