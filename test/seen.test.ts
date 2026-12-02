// Already seen = appeared in an earlier output/review-*.md: link match,
// normalized company + role match, no earlier reviews.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { after, describe, test } from "node:test";
import { classify } from "../src/classify.ts";
import { toReviewMarkdown } from "../src/review.ts";
import { loadEarlierReviews, normaliseName, parseReview, skipSeen } from "../src/seen.ts";
import type { ClassifiedJob, Job } from "../src/types.ts";

const NOW = new Date("2026-12-02T12:00:00Z");

function job(overrides: Partial<Job>): ClassifiedJob {
  return classify(
    {
      source: "Remotive",
      company: "Acme",
      title: "Frontend Engineer",
      url: "https://example.com/jobs/1",
      postedAt: new Date("2026-11-30T00:00:00Z"),
      locationText: "Worldwide",
      description: "React TypeScript",
      salary: null,
      employmentType: "",
      workplace: "remote",
      tags: [],
      sourceSeniority: [],
      ...overrides,
    },
    NOW,
  );
}

const tmp = await mkdtemp(join(tmpdir(), "job-scout-seen-"));
after(() => rm(tmp, { recursive: true, force: true }));

async function outputDir(name: string, files: Record<string, string>): Promise<URL> {
  const dir = join(tmp, name);
  await mkdir(dir, { recursive: true });
  for (const [f, text] of Object.entries(files)) await writeFile(join(dir, f), text);
  return pathToFileURL(`${dir}/`);
}

// An earlier review in the old layout ("Verdict and reason").
const OLD_REVIEW = [
  "# Job review 2026-11-20",
  "",
  "| # | Company | Role | Source | Verdict and reason | Posted | Link |",
  "|---|---|---|---|---|---|---|",
  "| 1 | Other Co | Some Role | Remotive | **Eligible**: worldwide | posted today | https://www.example.com/jobs/1/?utm_source=x |",
  "| 2 | ACME, Inc. | Frontend Engineer (m/f/d) \\| Remote | Himalayas | **Check** | posted today | https://himalayas.app/x |",
  "",
].join("\n");

describe("already seen in earlier reviews", () => {
  test("link match (ignoring www, tracking params, trailing slash)", async () => {
    const dir = await outputDir("link", { "review-2026-11-20.md": OLD_REVIEW });
    const entries = await loadEarlierReviews("2026-12-02", dir);
    const { fresh, skipped } = skipSeen(
      [job({ company: "Zed", title: "Backend Engineer" }), job({ company: "Zed", title: "Data Engineer", url: "https://example.com/jobs/2" })],
      entries,
    );
    assert.equal(skipped, 1);
    assert.deepEqual(fresh.map((j) => j.url), ["https://example.com/jobs/2"]);

    const md = toReviewMarkdown(fresh, NOW, { skippedSeen: skipped, dropped: 7 });
    assert.match(md, /^1 new, 1 skipped as seen, 7 dropped by filters\.$/m);
    assert.doesNotMatch(md, /example\.com\/jobs\/1 /);
    assert.doesNotMatch(md, /Already seen/);
  });

  test("normalized company + role match (case, punctuation, remote, (m/f/d), escaped |)", async () => {
    assert.equal(normaliseName("  Frontend Engineer (m/f/d) | Remote "), "frontend engineer");
    assert.equal(normaliseName("ACME, Inc."), "acme");
    const entries = parseReview(OLD_REVIEW);
    assert.equal(entries[1].role, "Frontend Engineer (m/f/d) | Remote");
    const { fresh, skipped } = skipSeen(
      [
        job({ company: "Acme", title: "Frontend Engineer", url: "https://boards.acme.com/42" }),
        job({ company: "Acme", title: "Backend Engineer", url: "https://boards.acme.com/43" }),
      ],
      entries,
    );
    assert.equal(skipped, 1);
    assert.deepEqual(fresh.map((j) => j.title), ["Backend Engineer"]);
  });

  test("no earlier reviews: everything is new", async () => {
    // No output dir at all.
    assert.deepEqual(await loadEarlierReviews("2026-12-02", pathToFileURL(join(tmp, "missing/"))), []);
    // Only today's file (the one being rewritten) and a later one: not earlier.
    const dir = await outputDir("today", { "review-2026-12-02.md": OLD_REVIEW, "jobs-2026-11-20.csv": "x" });
    const entries = await loadEarlierReviews("2026-12-02", dir);
    assert.deepEqual(entries, []);
    const jobs = [job({})];
    const { fresh, skipped } = skipSeen(jobs, entries);
    assert.deepEqual(fresh, jobs);
    assert.equal(skipped, 0);
  });

  test("reads the current layout too", () => {
    const md = toReviewMarkdown([job({ company: "Pipe | Co", title: "Dev" })], NOW, { skippedSeen: 0, dropped: 0 });
    assert.deepEqual(
      parseReview(md).map((e) => [e.company, e.role, e.link]),
      [["Pipe | Co", "Dev", "https://example.com/jobs/1"]],
    );
  });
});
