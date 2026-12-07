// Entry point: npm start           (uses cached responses younger than 1 hour)
//              npm start -- --refresh   (ignores the cache)
//              npm start -- --max-age 14 (job-site postings up to 14 days old; boards keep 90)
//              npm start -- --check-boards [slug ...] (which company board slugs return jobs)
//              npm start -- --skip-open-check (don't request each kept posting's URL)
import { parseCheckBoards, parseMaxAge } from "./args.ts";
import { checkBoards, formatBoardReport } from "./boards.ts";
import { config } from "./config.ts";
import { toJobsCsv } from "./csv.ts";
import { toDroppedMarkdown } from "./dropped.ts";
import { checkAllOpen } from "./openCheck.ts";
import { toReviewMarkdown } from "./review.ts";
import { runPipeline, type StepReport } from "./pipeline.ts";
import { writeRunFiles } from "./runFiles.ts";
import { loadEarlierReviews, skipSeen } from "./seen.ts";
import { fetchArbeitnow } from "./sources/arbeitnow.ts";
import { fetchAshby } from "./sources/ashby.ts";
import { fetchGreenhouse } from "./sources/greenhouse.ts";
import { fetchHimalayas } from "./sources/himalayas.ts";
import { fetchJobicy } from "./sources/jobicy.ts";
import { fetchLever } from "./sources/lever.ts";
import { fetchRemoteOk } from "./sources/remoteok.ts";
import { fetchRemotive } from "./sources/remotive.ts";
import { fetchWorkingNomads } from "./sources/workingnomads.ts";
import type { ClassifiedJob, Job } from "./types.ts";

const refresh = process.argv.includes("--refresh");
const skipOpenCheck = process.argv.includes("--skip-open-check");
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

const { kept, reports, flagCounts, dropped: dropRecords } = runPipeline(allJobs, now, { ...config, maxAgeDays });

console.log("Filter steps:");
for (const r of reports) printStep(r);

if (flagCounts.size > 0) {
  console.log("\nKept as Check because of (a job can have several):");
  for (const [reason, count] of [...flagCounts].sort((a, b) => b[1] - a[1])) {
    console.log(`      ${String(count).padStart(4)}  ${reason}`);
  }
}

// Jobs that appeared in any earlier review file are skipped completely
// (not in the CSV or the review). No earlier reviews: everything is new.
const { fresh: newJobs, skipped, seen } = skipSeen(kept, await loadEarlierReviews());
const dropped = dropRecords.length;

// Still-open check of the new postings. Closed ones are kept and listed.
let fresh: ClassifiedJob[] = newJobs;
if (skipOpenCheck) {
  fresh = newJobs.map((j) => ({ ...j, open: { status: "not checked" as const, detail: "--skip-open-check" } }));
} else {
  console.log(`\nChecking whether ${newJobs.length} new postings are still open...`);
  fresh = await checkAllOpen(newJobs);
  const by = (s: string) => fresh.filter((j) => j.open?.status === s).length;
  console.log(`  ${by("open")} open, ${by("closed")} closed, ${by("unknown")} unknown`);
}

const eligible = fresh.filter((j) => j.eligibility.verdict === "Eligible").length;
console.log(`\nKept ${fresh.length} new jobs (${eligible} Eligible, ${fresh.length - eligible} Check)`);
console.log(`  ${allJobs.length} fetched = ${fresh.length} new + ${dropped} dropped by filters + ${skipped} skipped as seen`);
// One stamp (the run's start time) for all three files; never overwrites.
const written = await writeRunFiles(
  [
    { prefix: "jobs", ext: "csv", text: toJobsCsv(fresh, now) },
    { prefix: "review", ext: "md", text: toReviewMarkdown(fresh, now, { skippedSeen: skipped, dropped }) },
    { prefix: "dropped", ext: "md", text: toDroppedMarkdown({ fetched: allJobs.length, kept: fresh.length, seen, dropped: dropRecords }, now) },
  ],
  now,
);
for (const path of written) console.log(`  wrote ${path}`);

function printStep(r: StepReport) {
  console.log(`  ${r.step.padEnd(20)} ${String(r.before).padStart(4)} in, ${String(r.dropped).padStart(4)} dropped`);
  const sorted = [...r.reasons].sort((a, b) => b[1] - a[1]);
  for (const [reason, count] of sorted) console.log(`      ${String(count).padStart(4)}  ${reason}`);
}
