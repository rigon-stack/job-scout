// File names for one run. Every run writes its own set of files, named by
// the local date and time the run STARTED: jobs-2026-12-07_1903.csv,
// review-2026-12-07_1903.md, dropped-2026-12-07_1903.md. A run that goes past
// midnight keeps its start stamp, and two runs on one day get different
// names. If the stamp is already taken (two runs in the same minute), the
// later run gets "-2", "-3", ...: jobs-2026-12-07_1903-2.csv.
// Nothing here ever overwrites a file: all writes use the "wx" flag.
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { formatDate } from "./text.ts";

export const OUTPUT_DIR = new URL("../output/", import.meta.url);

export type RunFile = { prefix: string; ext: string; text: string };

// Local start time as YYYY-MM-DD_HHMM.
export function runStamp(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${formatDate(now)}_${pad(now.getHours())}${pad(now.getMinutes())}`;
}

// Matches the old date-only names and the new stamped ones, with or without
// a clash suffix: review-2026-12-04.md, review-2026-12-07_1903.md,
// review-2026-12-07_1903-2.md.
export function isRunFile(name: string, prefix: string, ext: string): boolean {
  if (!name.startsWith(`${prefix}-`) || !name.endsWith(`.${ext}`)) return false;
  return /^\d{4}-\d{2}-\d{2}(_\d{4}(-\d+)?)?$/.test(name.slice(prefix.length + 1, -(ext.length + 1)));
}

const isExists = (err: unknown) => (err as NodeJS.ErrnoException).code === "EEXIST";

// Writes all files of one run under the same stamp and returns their paths
// ("output/<name>"), in the order given. The first file is the claim on the
// stamp: if it already exists, the next suffix is tried.
export async function writeRunFiles(files: RunFile[], now: Date, dir: URL = OUTPUT_DIR): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  const base = runStamp(now);
  for (let n = 1; n < 1000; n++) {
    const stamp = n === 1 ? base : `${base}-${n}`;
    const names = files.map((f) => `${f.prefix}-${stamp}.${f.ext}`);
    const taken = new Set(await readdir(dir));
    if (names.some((name) => taken.has(name))) continue;
    try {
      await writeFile(new URL(names[0], dir), files[0].text, { flag: "wx" });
    } catch (err) {
      if (isExists(err)) continue; // another run claimed this stamp just now
      throw err;
    }
    for (let i = 1; i < files.length; i++) await writeFile(new URL(names[i], dir), files[i].text, { flag: "wx" });
    return names.map((name) => `output/${name}`);
  }
  throw new Error(`No free file name for ${base} in output/`);
}
