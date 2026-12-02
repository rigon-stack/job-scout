// Entry point: npm start           (uses cached responses younger than 1 hour)
//              npm start -- --refresh   (ignores the cache)
//              npm start -- --max-age 14 (job-site postings up to 14 days old; boards keep 90)
//              npm start -- --check-boards [slug ...] (which company board slugs return jobs)
import { parseCheckBoards, parseMaxAge } from "./args.ts";
import { checkBoards, formatBoardReport } from "./boards.ts";
import { config } from "./config.ts";
import { writeCsv } from "./csv.ts";
import { writeReview } from "./review.ts";
import { runPipeline, type StepReport } from "./pipeline.ts";
import { loadSeen, splitSeen } from "./seen.ts";
import { fetchArbeitnow } from "./sources/arbeitnow.ts";
import { fetchAshby } from "./sources/ashby.ts";
import { fetchGreenhouse } from "./sources/greenhouse.ts";
import { fetchHimalayas } from "./sources/himalayas.ts";
import { fetchJobicy } from "./sources/jobicy.ts";
import { fetchLever } from "./sources/lever.ts";
import { fetchRemoteOk } from "./sources/remoteok.ts";
import { fetchRemotive } from "./sources/remotive.ts";
import { fetchWorkingNomads } from "./sources/workingnomads.ts";
import type { Job } from "./types.ts";

const refresh = process.argv.includes("--refresh");
const { greenhouse, lever, ashby } = config.companies;
let maxAgeDays: number;
let boardSlugs: string[] | null;
try {
  maxAgeDays = parseMaxAge(process.argv.slice(2), config.maxAgeDays);
  boardSlugs = parseCheckBoards(process.argv.slice(2), [...greenhouse, ...lever, ...ashby]);
} catch (err) {
  console.error(`Error: ${(err as Error).message}`);
  process.exit(1);
}

// --check-boards: report which slugs return jobs, then stop (no job search).
if (boardSlugs) {
  console.log(`Checking ${boardSlugs.length} slugs on Greenhouse, Lever and Ashby...`);
  console.log(formatBoardReport(await checkBoards(boardSlugs)));
  process.exit(0);
}
const now = new Date();

// Company boards come first so dedupe keeps the direct posting.
const fetches: Array<{ label: string; run: () => Promise<Job[]> }> = [
  ...greenhouse.map((slug) => ({ label: `Greenhouse: ${slug}`, run: () => fetchGreenhouse(slug, refresh) })),
  ...lever.map((slug) => ({ label: `Lever: ${slug}`, run: () => fetchLever(slug, refresh) })),
  ...ashby.map((slug) => ({ label: `Ashby: ${slug}`, run: () => fetchAshby(slug, refresh) })),
  ...config.himalayasQueries.map((q) => ({ label: `Himalayas: "${q}"`, run: () => fetchHimalayas(q, refresh) })),
  ...config.remotiveSearches.map((t) => ({ label: `Remotive: "${t}"`, run: () => fetchRemotive(t, refresh) })),
  { label: "Remote OK", run: () => fetchRemoteOk(refresh) },
  { label: "Arbeitnow", run: () => fetchArbeitnow(refresh) },
  { label: "Jobicy", run: () => fetchJobicy(refresh) },
  { label: "Working Nomads", run: () => fetchWorkingNomads(refresh) },
];

console.log(`Max age: ${maxAgeDays} days for job sites, ${config.boardMaxAgeDays} days for company boards`);
console.log(`Fetching${refresh ? " (refresh)" : " (1h cache)"}...`);
const allJobs: Job[] = [];
for (const { label, run } of fetches) {
  try {
    const jobs = await run();
    allJobs.push(...jobs);
    console.log(`  ${label.padEnd(30)} ${String(jobs.length).padStart(4)}`);
  } catch (err) {
    // One broken source should not stop the run.
    console.log(`  ${label.padEnd(30)} FAILED: ${(err as Error).message}`);
  }
}
console.log(`  ${"Total".padEnd(30)} ${String(allJobs.length).padStart(4)}\n`);

const { kept, reports, flagCounts } = runPipeline(allJobs, now, { ...config, maxAgeDays });

console.log("Filter steps:");
for (const r of reports) printStep(r);

if (flagCounts.size > 0) {
  console.log("\nKept as Check because of (a job can have several):");
  for (const [reason, count] of [...flagCounts].sort((a, b) => b[1] - a[1])) {
    console.log(`      ${String(count).padStart(4)}  ${reason}`);
  }
}

// Jobs already in data/seen.csv leave the main list (and the CSV) and get
// their own section at the end of the review file. No file: nothing changes.
const seenEntries = await loadSeen();
const { fresh, seen } = splitSeen(kept, seenEntries);

const eligible = fresh.filter((j) => j.eligibility.verdict === "Eligible").length;
console.log(`\nKept ${fresh.length} jobs (${eligible} Eligible, ${fresh.length - eligible} Check)`);
if (seenEntries) console.log(`Already seen: ${seen.length} (data/seen.csv has ${seenEntries.length} rows)`);
console.log(`  wrote ${await writeCsv(fresh, now)}`);
console.log(`  wrote ${await writeReview(fresh, now, seen)}`);

function printStep(r: StepReport) {
  console.log(`  ${r.step.padEnd(20)} ${String(r.before).padStart(4)} in, ${String(r.dropped).padStart(4)} dropped`);
  const sorted = [...r.reasons].sort((a, b) => b[1] - a[1]);
  for (const [reason, count] of sorted) console.log(`      ${String(count).padStart(4)}  ${reason}`);
}
