import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { classify } from "../src/classify.ts";
import { postedText, safeCell, toCsv, toTrackerRow, trackerDate, TRACKER_COLUMNS } from "../src/csv.ts";
import { mdCell } from "../src/review.ts";
import { dedupe, isTooOld, normaliseUrl, runPipeline } from "../src/pipeline.ts";
import { formatDate, htmlToText, parseDate } from "../src/text.ts";
import type { Job } from "../src/types.ts";

function job(overrides: Partial<Job>): Job {
  return {
    source: "Remotive",
    company: "Acme",
    title: "Developer",
    url: "https://example.com/jobs/1",
    postedAt: new Date("2026-09-30T00:00:00Z"),
    locationText: "Worldwide",
    description: "",
    salary: null,
    employmentType: "",
    workplace: "remote",
    tags: [],
    sourceSeniority: [],
    ...overrides,
  };
}

describe("dedupe", () => {
  test("same URL ignoring www, query string and trailing slash", () => {
    assert.equal(normaliseUrl("https://www.Example.com/jobs/1/?utm_source=x"), "example.com/jobs/1");
    const { kept, report } = dedupe([
      job({ url: "https://example.com/jobs/1" }),
      job({ url: "https://www.example.com/jobs/1/?ref=remoteok", title: "Other title" }),
    ]);
    assert.equal(kept.length, 1);
    assert.equal(report.reasons.get("same URL"), 1);
  });

  test("same company + title on ONE board is kept (US and EMEA copies)", () => {
    const { kept } = dedupe([
      job({ source: "Greenhouse", title: "Software Engineer", url: "https://x.com/1", locationText: "Remote - United States" }),
      job({ source: "Greenhouse", title: "Software Engineer", url: "https://x.com/2", locationText: "Remote - EMEA" }),
    ]);
    assert.equal(kept.length, 2);
  });

  test("query params that identify a job are kept, tracking params are not", () => {
    assert.notEqual(normaliseUrl("https://careers.acme.com/job?id=1"), normaliseUrl("https://careers.acme.com/job?id=2"));
    assert.equal(normaliseUrl("https://acme.com/job?id=1&utm_source=x"), "acme.com/job?id=1");
  });

  test("same company + title from different sources keeps the first one", () => {
    const { kept } = dedupe([
      job({ source: "Ashby", company: "PostHog", title: "Product Engineer", url: "https://jobs.ashbyhq.com/posthog/1" }),
      job({ source: "Himalayas", company: "Posthog", title: "Product engineer", url: "https://himalayas.app/x" }),
    ]);
    assert.equal(kept.length, 1);
    assert.equal(kept[0]?.source, "Ashby");
  });
});

describe("isTooOld", () => {
  const now = new Date("2026-10-02T12:00:00Z");
  test("31 days old is dropped, 29 days is kept", () => {
    assert.equal(isTooOld(job({ postedAt: new Date("2026-09-01T00:00:00Z") }), now, 30), true);
    assert.equal(isTooOld(job({ postedAt: new Date("2026-09-03T12:00:00Z") }), now, 30), false);
  });
  test("jobs without a date are kept", () => {
    assert.equal(isTooOld(job({ postedAt: null }), now, 30), false);
  });
});

describe("age rule", () => {
  const now = new Date("2026-10-02T12:00:00Z");
  const age = { maxAgeDays: 30, boardSources: ["Greenhouse", "Lever", "Ashby"] as Job["source"][], boardMaxAgeDays: 90 };
  // An otherwise perfect match, posted 60 days ago.
  const sixtyDays = { postedAt: new Date("2026-08-03T12:00:00Z"), title: "Junior Product Engineer", description: "TypeScript and React" };

  test("company-board jobs up to 90 days old are kept", () => {
    const { kept } = runPipeline([job({ ...sixtyDays, source: "Ashby", url: "https://jobs.ashbyhq.com/x/1" })], now, age);
    assert.equal(kept.length, 1);
  });

  test("company-board jobs older than 90 days are dropped (489-day Supabase posting)", () => {
    const old = job({ ...sixtyDays, postedAt: new Date("2025-05-30T12:00:00Z"), source: "Ashby" });
    const { kept, reports } = runPipeline([old], now, age);
    assert.equal(kept.length, 0);
    assert.equal(reports[1]?.reasons.get("older than 90 days (Ashby)"), 1);
  });

  test("'future position' in the title alone is kept as Check, in the description it is dropped", () => {
    const inTitle = job({ ...sixtyDays, postedAt: now, title: "Junior Product Engineer - Future Position" });
    const r1 = runPipeline([inTitle], now, age);
    assert.equal(r1.kept.length, 1);
    assert.equal(r1.kept[0]?.eligibility.verdict, "Check");
    assert.ok(r1.kept[0]?.flags.some((f) => f.reason === "possibly not a current opening, read in full"));
    const inDescription = job({ ...sixtyDays, postedAt: now, description: "TypeScript and React. This is a future position." });
    const r2 = runPipeline([inDescription], now, age);
    assert.equal(r2.kept.length, 0);
    assert.equal(r2.reports[2]?.reasons.get('says "future position"'), 1);
    assert.equal(r2.dropped[0]?.detail, 'description: "future position"');
  });

  test("job-site postings keep the 30-day limit", () => {
    const { kept, reports } = runPipeline([job({ ...sixtyDays, source: "Remotive" })], now, age);
    assert.equal(kept.length, 0);
    assert.equal(reports[1]?.reasons.get("older than 30 days (Remotive)"), 1);
  });

  test("a shorter job-site limit (--max-age 7) leaves the 90-day board limit alone", () => {
    const short = { ...age, maxAgeDays: 7 };
    const tenDays = { ...sixtyDays, postedAt: new Date("2026-09-22T12:00:00Z") };
    const { kept, reports } = runPipeline(
      [
        job({ ...tenDays, source: "Remotive" }),
        job({ ...sixtyDays, source: "Ashby", url: "https://jobs.ashbyhq.com/x/1", company: "Board Co" }),
      ],
      now,
      short,
    );
    assert.deepEqual(kept.map((j) => j.source), ["Ashby"]);
    assert.equal(reports[1]?.reasons.get("older than 7 days (Remotive)"), 1);
  });

  test("Notes says how many days ago", () => {
    assert.equal(postedText(new Date("2026-09-20T09:00:00Z"), now), "posted 12 days ago (2026-09-20)");
    assert.equal(postedText(new Date("2026-10-02T08:00:00Z"), now), "posted today (2026-10-02)");
    assert.equal(postedText(null, now), "no posted date");
    // 20 hours ago but on the previous calendar day is "1 day ago", not "today".
    assert.equal(postedText(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 18), new Date(now.getFullYear(), now.getMonth(), now.getDate(), 14)), `posted 1 day ago (${formatDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))})`);
  });
});

describe("output helpers", () => {
  test("Greenhouse double-escaped HTML becomes plain text (greenhouse.json)", () => {
    const html = "&lt;div class=&quot;content-intro&quot;&gt;&lt;h2&gt;About Vercel:&lt;/h2&gt;&lt;p&gt;We &amp;amp; you&lt;/p&gt;";
    assert.equal(htmlToText(html), "About Vercel:\nWe & you");
  });

  test("an out-of-range HTML entity does not throw", () => {
    assert.equal(htmlToText("a &#99999999; b"), "a &#99999999; b");
  });

  test("parseDate handles every source's format and rejects garbage", () => {
    assert.equal(parseDate("2026-09-30T13:15:26")?.toISOString(), "2026-09-30T13:15:26.000Z"); // remotive, no tz
    assert.equal(parseDate("2026-09-30T18:24:42+00:00")?.toISOString(), "2026-09-30T18:24:42.000Z"); // remoteok
    assert.equal(parseDate(1790941725)?.toISOString(), "2026-10-02T11:48:45.000Z"); // himalayas seconds
    assert.equal(parseDate(1782214185805, "ms")?.getUTCFullYear(), 2026); // lever ms
    assert.equal(parseDate("not a date"), null);
    assert.equal(parseDate(null), null);
  });

  test("CSV quotes commas, quotes and newlines", () => {
    assert.equal(toCsv([["a,b", 'say "hi"', "x"]]), '"a,b","say ""hi""",x\r\n');
  });

  test("cells that look like formulas are made plain text", () => {
    assert.equal(safeCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
    assert.equal(safeCell("\t=1+1"), "'=1+1");
    assert.equal(safeCell("Remote (EMEA)"), "Remote (EMEA)");
  });

  test("tracker row: Last update in tracker format, Himalayas Source", () => {
    const now = new Date(2026, 9, 7);
    assert.equal(trackerDate(now), "07 Oct 2026");
    const row = toTrackerRow(classify(job({ source: "Himalayas" })), now);
    assert.equal(row[TRACKER_COLUMNS.indexOf("Source")], "Himalayas");
    assert.equal(row[TRACKER_COLUMNS.indexOf("Last update")], "07 Oct 2026");
  });
});

describe("review markdown", () => {
  test("a '|' in a title doesn't break the table", () => {
    assert.equal(mdCell("Cyber Security Engineer | Remote - Contract"), "Cyber Security Engineer \\| Remote - Contract");
    assert.equal(mdCell("line one\nline two"), "line one line two");
  });
});

describe("internships through the pipeline", () => {
  const now = new Date("2026-10-02T12:00:00Z");
  const age = { maxAgeDays: 30, boardSources: [], boardMaxAgeDays: 90 };
  const intern = (description: string, url: string) =>
    job({ title: "Software Engineer Intern", employmentType: "Internship", url, description });

  test("kept internships reach the CSV with Level 'Internship'; student-only and unpaid ones are dropped", () => {
    const { kept, reports } = runPipeline(
      [
        intern("Open to recent graduates. Paid, EUR 1,200 per month. TypeScript and React.", "https://x.com/1"),
        intern("Open to recent graduates. TypeScript and React.", "https://x.com/2"),
        intern("Must be currently enrolled. TypeScript and React.", "https://x.com/3"),
        intern("Unpaid. TypeScript and React.", "https://x.com/4"),
      ].map((j, i) => ({ ...j, company: `Co ${i}` })),
      now,
      age,
    );
    const levels = kept.map((j) => toTrackerRow(j, now)[TRACKER_COLUMNS.indexOf("Level")]);
    assert.deepEqual(levels.sort(), ["Internship", "Internship, pay not stated"]);
    const level = reports.find((r) => r.step === "Level");
    assert.equal(level?.reasons.get("internship for current students"), 1);
    assert.equal(level?.reasons.get("internship is unpaid"), 1);
  });
});
