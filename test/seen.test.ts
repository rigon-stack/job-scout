// data/seen.csv: link match, normalized company + role match, no file.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { classify } from "../src/classify.ts";
import { toReviewMarkdown } from "../src/review.ts";
import { loadSeen, normaliseName, parseSeen, splitSeen } from "../src/seen.ts";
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

describe("seen list", () => {
  test("link match (ignoring www, tracking params, trailing slash)", () => {
    const entries = parseSeen(
      "company,role,link,status,date\nSomething Else,Other Role,https://www.example.com/jobs/1/?utm_source=x,Applied,2026-11-20\n",
    );
    const { fresh, seen } = splitSeen([job({}), job({ url: "https://example.com/jobs/2", title: "Backend Engineer" })], entries);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].job.url, "https://example.com/jobs/1");
    assert.deepEqual(fresh.map((j) => j.url), ["https://example.com/jobs/2"]);

    const md = toReviewMarkdown(fresh, NOW, seen);
    const [main, seenPart] = md.split("## Already seen");
    assert.ok(seenPart, "has an Already seen section");
    assert.match(seenPart, /\*\*Seen \(Applied 2026-11-20\)\*\*/);
    assert.match(seenPart, /example\.com\/jobs\/1/);
    assert.doesNotMatch(main, /example\.com\/jobs\/1 /);
    assert.match(main, /^1 jobs:/m);
  });

  test("normalized company + role match (case, punctuation, remote, (m/f/d))", () => {
    assert.equal(normaliseName("  Frontend Engineer (m/f/d) - Remote "), "frontend engineer");
    assert.equal(normaliseName("ACME, Inc."), "acme");
    const entries = parseSeen(
      'company,role,link,status,date\n"ACME, Inc.","Frontend Engineer (m/f/d) - Remote",,Rejected,2026-10-05\n',
    );
    const { fresh, seen } = splitSeen(
      [job({ company: "Acme", title: "Frontend Engineer", url: "https://boards.acme.com/42" })],
      entries,
    );
    assert.equal(fresh.length, 0);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].entry.status, "Rejected");
    assert.match(toReviewMarkdown(fresh, NOW, seen), /\*\*Seen \(Rejected 2026-10-05\)\*\*/);

    // A different role at the same company is not seen.
    assert.equal(splitSeen([job({ title: "Backend Engineer", url: "https://x.com/9" })], entries).seen.length, 0);
  });

  test("no file: nothing changes", async () => {
    const entries = await loadSeen(join(tmp, "missing.csv"));
    assert.equal(entries, null);
    const jobs = [job({})];
    const { fresh, seen } = splitSeen(jobs, entries);
    assert.deepEqual(fresh, jobs);
    assert.equal(seen.length, 0);
    assert.equal(toReviewMarkdown(fresh, NOW, seen), toReviewMarkdown(jobs, NOW));
    assert.doesNotMatch(toReviewMarkdown(fresh, NOW, seen), /Already seen/);
  });

  test("loads an existing file", async () => {
    const path = join(tmp, "seen.csv");
    await writeFile(path, "﻿company,role,link,status,date\r\nAcme,Frontend Engineer,,Applied,2026-11-01\r\n");
    assert.deepEqual(await loadSeen(path), [
      { company: "Acme", role: "Frontend Engineer", link: "", status: "Applied", date: "2026-11-01" },
    ]);
  });
});
