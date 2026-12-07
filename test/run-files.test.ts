// One set of files per run: two runs on one day, a run past midnight, two
// runs in the same minute, and the seen filter reading old and new names.
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { after, describe, test } from "node:test";
import { classify } from "../src/classify.ts";
import { toJobsCsv } from "../src/csv.ts";
import { toDroppedMarkdown } from "../src/dropped.ts";
import { toReviewMarkdown } from "../src/review.ts";
import { isRunFile, runStamp, writeRunFiles } from "../src/runFiles.ts";
import { loadEarlierReviews, skipSeen } from "../src/seen.ts";
import type { ClassifiedJob } from "../src/types.ts";

const tmp = await mkdtemp(join(tmpdir(), "job-scout-runs-"));
after(() => rm(tmp, { recursive: true, force: true }));

let dirs = 0;
async function emptyDir(): Promise<URL> {
  return pathToFileURL(`${await mkdtemp(join(tmp, `d${dirs++}-`))}/`);
}

function job(n: number, now: Date): ClassifiedJob {
  return classify(
    {
      source: "Remotive",
      company: `Company ${n}`,
      title: `Frontend Engineer ${n}`,
      url: `https://example.com/jobs/${n}`,
      postedAt: new Date(now.getTime() - 86_400_000),
      locationText: "Worldwide",
      description: "React TypeScript",
      salary: null,
      employmentType: "",
      workplace: "remote",
      tags: [],
      sourceSeniority: [],
    },
    now,
  );
}

// What the CLI does at the end of a run: skip what earlier reviews hold,
// then write the three files. `start` is the run's start time (local).
async function run(dir: URL, start: Date, kept: ClassifiedJob[]) {
  const { fresh, skipped, seen } = skipSeen(kept, await loadEarlierReviews(dir));
  const paths = await writeRunFiles(
    [
      { prefix: "jobs", ext: "csv", text: toJobsCsv(fresh, start) },
      { prefix: "review", ext: "md", text: toReviewMarkdown(fresh, start, { skippedSeen: skipped, dropped: 0 }) },
      { prefix: "dropped", ext: "md", text: toDroppedMarkdown({ fetched: kept.length, kept: fresh.length, seen, dropped: [] }, start) },
    ],
    start,
    dir,
  );
  return { fresh, skipped, names: paths.map((p) => p.replace("output/", "")) };
}

const read = (dir: URL, name: string) => readFile(new URL(name, dir), "utf8");

describe("run file names", () => {
  test("stamp is the local start date and time", () => {
    assert.equal(runStamp(new Date(2026, 11, 7, 19, 3, 59)), "2026-12-07_1903");
    assert.equal(runStamp(new Date(2026, 0, 5, 0, 7)), "2026-01-05_0007");
  });

  test("two runs on the same day write separate files and the first run's stay as they were", async () => {
    const dir = await emptyDir();
    const morning = new Date(2026, 11, 7, 9, 15);
    const evening = new Date(2026, 11, 7, 19, 3);
    const a = await run(dir, morning, [job(1, morning), job(2, morning)]);
    const before = await Promise.all(a.names.map((n) => read(dir, n)));
    const b = await run(dir, evening, [job(1, evening), job(2, evening), job(3, evening)]);

    assert.deepEqual(a.names, ["jobs-2026-12-07_0915.csv", "review-2026-12-07_0915.md", "dropped-2026-12-07_0915.md"]);
    assert.deepEqual(b.names, ["jobs-2026-12-07_1903.csv", "review-2026-12-07_1903.md", "dropped-2026-12-07_1903.md"]);
    assert.deepEqual((await readdir(dir)).sort(), [...a.names, ...b.names].sort());
    assert.deepEqual(await Promise.all(a.names.map((n) => read(dir, n))), before);
    // The evening run skips what the morning run already listed.
    assert.equal(b.skipped, 2);
    assert.deepEqual(b.fresh.map((j) => j.url), ["https://example.com/jobs/3"]);
  });

  test("a run past midnight keeps its start stamp and the next day's run doesn't overwrite it", async () => {
    const dir = await emptyDir();
    // Starts 3 Dec 23:50 and finishes after midnight: named by its start.
    const late = new Date(2026, 11, 3, 23, 50);
    const a = await run(dir, late, [job(1, late), job(2, late)]);
    assert.deepEqual(a.names, ["jobs-2026-12-03_2350.csv", "review-2026-12-03_2350.md", "dropped-2026-12-03_2350.md"]);
    // A run that starts just after midnight, then the real 4 Dec run.
    const night = new Date(2026, 11, 4, 0, 20);
    const b = await run(dir, night, [job(3, night)]);
    const before = await Promise.all([...a.names, ...b.names].map((n) => read(dir, n)));
    const day = new Date(2026, 11, 4, 22, 10);
    const c = await run(dir, day, [job(1, day), job(2, day), job(3, day), job(4, day)]);

    assert.deepEqual(b.names, ["jobs-2026-12-04_0020.csv", "review-2026-12-04_0020.md", "dropped-2026-12-04_0020.md"]);
    assert.deepEqual(c.names, ["jobs-2026-12-04_2210.csv", "review-2026-12-04_2210.md", "dropped-2026-12-04_2210.md"]);
    assert.equal((await readdir(dir)).length, 9);
    assert.deepEqual(await Promise.all([...a.names, ...b.names].map((n) => read(dir, n))), before);
    // Postings from both night runs are still seen.
    assert.equal(c.skipped, 3);
    assert.deepEqual(c.fresh.map((j) => j.url), ["https://example.com/jobs/4"]);
  });

  test("two runs in the same minute: the second gets a suffix, nothing is overwritten", async () => {
    const dir = await emptyDir();
    const t1 = new Date(2026, 11, 7, 19, 3, 5);
    const t2 = new Date(2026, 11, 7, 19, 3, 40);
    const a = await run(dir, t1, [job(1, t1)]);
    const first = await read(dir, a.names[1]);
    const b = await run(dir, t2, [job(2, t2)]);
    const c = await run(dir, t2, [job(3, t2)]);
    assert.deepEqual(b.names, ["jobs-2026-12-07_1903-2.csv", "review-2026-12-07_1903-2.md", "dropped-2026-12-07_1903-2.md"]);
    assert.deepEqual(c.names, ["jobs-2026-12-07_1903-3.csv", "review-2026-12-07_1903-3.md", "dropped-2026-12-07_1903-3.md"]);
    assert.equal(await read(dir, a.names[1]), first);
    assert.equal((await readdir(dir)).length, 9);
  });

  test("same minute, started at once: every run still gets its own files", async () => {
    const dir = await emptyDir();
    const now = new Date(2026, 11, 7, 19, 3);
    const file = (text: string) => [
      { prefix: "jobs", ext: "csv", text },
      { prefix: "review", ext: "md", text },
      { prefix: "dropped", ext: "md", text },
    ];
    const results = await Promise.all(["a", "b", "c", "d"].map((t) => writeRunFiles(file(t), now, dir)));
    assert.equal(new Set(results.flat()).size, 12);
    for (const [i, paths] of results.entries()) {
      for (const p of paths) assert.equal(await read(dir, p.replace("output/", "")), ["a", "b", "c", "d"][i]);
    }
  });

  test("a stray file with the same stamp is never overwritten", async () => {
    const dir = await emptyDir();
    const now = new Date(2026, 11, 7, 19, 3);
    await writeFile(new URL("dropped-2026-12-07_1903.md", dir), "keep me");
    const { names } = await run(dir, now, [job(1, now)]);
    assert.deepEqual(names, ["jobs-2026-12-07_1903-2.csv", "review-2026-12-07_1903-2.md", "dropped-2026-12-07_1903-2.md"]);
    assert.equal(await read(dir, "dropped-2026-12-07_1903.md"), "keep me");
  });
});

describe("seen filter reads old and new review file names", () => {
  const review = (n: number) =>
    ["| # | Company | Role | Link |", "|---|---|---|---|", `| 1 | Company ${n} | Frontend Engineer ${n} | https://example.com/jobs/${n} |`, ""].join("\n");

  test("which names count as review files", () => {
    for (const n of ["review-2026-12-04.md", "review-2026-12-07_1903.md", "review-2026-12-07_1903-2.md", "review-2026-12-07_1903-12.md"]) {
      assert.equal(isRunFile(n, "review", "md"), true, n);
    }
    for (const n of ["jobs-2026-12-04.csv", "dropped-2026-12-04.md", "review-notes.md", "review-2026-12-04.md.bak", "review-2026-12-07_19.md", "xreview-2026-12-04.md"]) {
      assert.equal(isRunFile(n, "review", "md"), false, n);
    }
  });

  test("date-only, stamped and suffixed files are all read, today's included", async () => {
    const dir = await emptyDir();
    await writeFile(new URL("review-2026-11-20.md", dir), review(1)); // old name
    await writeFile(new URL("review-2026-12-07.md", dir), review(2)); // old name, today
    await writeFile(new URL("review-2026-12-06_2355.md", dir), review(3)); // new name
    await writeFile(new URL("review-2026-12-07_0915.md", dir), review(4)); // new name, today
    await writeFile(new URL("review-2026-12-07_0915-2.md", dir), review(5)); // new name with suffix
    await writeFile(new URL("dropped-2026-12-07_0915.md", dir), review(6)); // not a review file
    await writeFile(new URL("jobs-2026-12-07_0915.csv", dir), review(7));

    const entries = await loadEarlierReviews(dir);
    assert.deepEqual(entries.map((e) => e.link).sort(), [1, 2, 3, 4, 5].map((n) => `https://example.com/jobs/${n}`));

    const now = new Date(2026, 11, 7, 19, 3);
    const { fresh, skipped } = skipSeen([1, 2, 3, 4, 5, 6, 7].map((n) => job(n, now)), entries);
    assert.equal(skipped, 5);
    assert.deepEqual(fresh.map((j) => j.url), ["https://example.com/jobs/6", "https://example.com/jobs/7"]);
  });
});
