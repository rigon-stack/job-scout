// Source adapters, paging, HTTP 429 retry, --check-boards and the review file.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { parseCheckBoards } from "../src/args.ts";
import { boardUrl, checkBoards, formatBoardReport } from "../src/boards.ts";
import { classify } from "../src/classify.ts";
import { config } from "../src/config.ts";
import { getJson, retryAfterMs } from "../src/http.ts";
import { toReviewMarkdown } from "../src/review.ts";
import { fetchHimalayas, himalayasSearchUrl, type HimalayasJob } from "../src/sources/himalayas.ts";
import { fetchJobicy, jobicyToJob, jobicyUrl, type JobicyJob } from "../src/sources/jobicy.ts";
import { workingNomadsToJob, type WorkingNomadsJob } from "../src/sources/workingnomads.ts";
import type { Job } from "../src/types.ts";

// Small made-up responses in test/fixtures/, shaped like the real APIs.
const sample = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));

describe("Himalayas paging", () => {
  const himalayasJob = sample("himalayas").jobs[0] as HimalayasJob;
  // Fake getter: `total` jobs in pages of 20; records every URL asked for.
  const fakeGet = (total: number, urls: string[]) => async (_key: string, url: string) => {
    urls.push(url);
    const page = Number(new URL(url).searchParams.get("page") ?? "1");
    const count = Math.max(0, Math.min(20, total - (page - 1) * 20));
    return { totalCount: total, jobs: Array.from({ length: count }, (_, i) => ({ ...himalayasJob, guid: `${page}-${i}` })) };
  };

  test("the new queries are configured, country stays XK", () => {
    for (const q of ["full stack", "software engineer", "javascript", "next.js", "ai engineer", "product engineer", "backend"]) {
      assert.ok(config.himalayasQueries.includes(q), q);
    }
    assert.equal(config.himalayasCountry, "XK");
    assert.equal(config.himalayasMaxPerQuery, 100);
  });
  test("pages until 100 jobs (5 pages), never more", async () => {
    const urls: string[] = [];
    const jobs = await fetchHimalayas("react", false, 100, fakeGet(500, urls));
    assert.equal(jobs.length, 100);
    assert.equal(urls.length, 5);
    assert.equal(new URL(urls[4]!).searchParams.get("page"), "5");
    assert.equal(new URL(urls[0]!).searchParams.get("country"), "XK");
  });
  test("stops at a short page or totalCount", async () => {
    const urls: string[] = [];
    assert.equal((await fetchHimalayas("react", false, 100, fakeGet(45, urls))).length, 45);
    assert.equal(urls.length, 3);
    const urls2: string[] = [];
    assert.equal((await fetchHimalayas("react", false, 100, fakeGet(40, urls2))).length, 40);
    assert.equal(urls2.length, 2, "page 2 reaches totalCount, no 3rd call");
  });
  test("page 1 has no page param; the query is URL-encoded", () => {
    const u = new URL(himalayasSearchUrl("next.js", 1));
    assert.equal(u.searchParams.get("page"), null);
    assert.equal(u.searchParams.get("q"), "next.js");
    assert.equal(new URL(himalayasSearchUrl("full stack", 2)).searchParams.get("page"), "2");
  });
});

describe("HTTP 429: back off and retry once", () => {
  test("Retry-After in seconds or as a date, capped, with a fallback", () => {
    assert.equal(retryAfterMs("5", 10_000, 60_000), 5_000);
    assert.equal(retryAfterMs(null, 10_000, 60_000), 10_000);
    assert.equal(retryAfterMs("soon", 10_000, 60_000), 10_000);
    assert.equal(retryAfterMs("600", 10_000, 60_000), 60_000);
    const now = Date.parse("2026-11-30T12:00:00Z");
    assert.equal(retryAfterMs("Mon, 30 Nov 2026 12:00:07 GMT", 10_000, 60_000, now), 7_000);
    assert.equal(retryAfterMs("Mon, 30 Nov 2026 11:00:00 GMT", 10_000, 60_000, now), 0);
  });

  // Stubs fetch and shortens the waits so the test runs fast.
  async function withFetch(responses: Response[], run: (calls: string[]) => Promise<void>) {
    const realFetch = globalThis.fetch;
    const saved = { delayMs: config.delayMs, retryWaitMs: config.retryWaitMs, retryMaxWaitMs: config.retryMaxWaitMs };
    const calls: string[] = [];
    Object.assign(config, { delayMs: 0, retryWaitMs: 1, retryMaxWaitMs: 5 });
    globalThis.fetch = (async (input: string | URL | Request) => {
      calls.push(String(input));
      return responses.shift() ?? new Response("{}", { status: 200 });
    }) as typeof fetch;
    try {
      await run(calls);
    } finally {
      globalThis.fetch = realFetch;
      Object.assign(config, saved);
    }
  }

  test("a 429 then 200 returns the body after one retry", async () => {
    await withFetch(
      [new Response("", { status: 429, headers: { "Retry-After": "0" } }), Response.json({ ok: 1 })],
      async (calls) => {
        assert.deepEqual(await getJson("https://retry-test.example/a"), { ok: 1 });
        assert.equal(calls.length, 2);
      },
    );
  });
  test("two 429s in a row fail (only one retry)", async () => {
    await withFetch([new Response("", { status: 429 }), new Response("", { status: 429 }), Response.json({})], async (calls) => {
      await assert.rejects(getJson("https://retry-test.example/b"), /HTTP 429/);
      assert.equal(calls.length, 2);
    });
  });
});

describe("Jobicy", () => {
  const body = sample("jobicy");
  test("maps the fixture (fixtures/jobicy.json)", () => {
    const raw = body.jobs[1] as JobicyJob;
    const j = jobicyToJob(raw);
    assert.equal(j.source, "Jobicy");
    assert.equal(j.title, raw.jobTitle.trim());
    assert.match(j.url, /^https:\/\/jobicy\.com\/jobs\//, "link stays on Jobicy (their terms)");
    assert.equal(j.workplace, "remote");
    assert.ok(j.postedAt instanceof Date);
    assert.ok(!j.description.includes("<"), "HTML stripped");
  });
  test("'Any' level is no label; Senior/Director are passed on", () => {
    const raw = body.jobs[0] as JobicyJob;
    assert.deepEqual(jobicyToJob({ ...raw, jobLevel: "Any" }).sourceSeniority, []);
    assert.deepEqual(jobicyToJob({ ...raw, jobLevel: "Senior" }).sourceSeniority, ["Senior"]);
    assert.equal(jobicyToJob({ ...raw, jobGeo: "Canada,  USA" }).locationText, "Canada, USA");
  });
  test("follows nextCursor up to the page limit, kept an hour even with --refresh", async () => {
    const calls: Array<{ url: string; minAge: number | undefined }> = [];
    const get = async (_k: string, url: string, _r: boolean, minAge?: number) => {
      calls.push({ url, minAge });
      return { jobs: body.jobs.slice(0, 2), nextCursor: `c${calls.length}`, hasMore: true };
    };
    const jobs = await fetchJobicy(true, 3, get);
    assert.equal(calls.length, 3);
    assert.equal(jobs.length, 6);
    assert.equal(new URL(calls[1]!.url).searchParams.get("cursor"), "c1");
    assert.ok(calls.every((c) => c.minAge === 60 * 60 * 1000));
    assert.equal(new URL(jobicyUrl(null)).searchParams.get("industry"), "engineering");
  });
  test("stops when there is no next page", async () => {
    let n = 0;
    await fetchJobicy(false, 3, async () => (n++, { jobs: [], nextCursor: null, hasMore: false }));
    assert.equal(n, 1);
  });
});

describe("Working Nomads", () => {
  test("maps the fixture (fixtures/workingnomads.json)", () => {
    const raw = sample("workingnomads")[0] as WorkingNomadsJob;
    const j = workingNomadsToJob(raw);
    assert.equal(j.source, "Working Nomads");
    assert.equal(j.company, raw.company_name.trim());
    assert.match(j.url, /workingnomads\.com/);
    assert.ok(j.tags.includes(raw.category_name));
    assert.ok(j.postedAt instanceof Date);
  });
});

describe("--check-boards", () => {
  test("parses slugs after the flag; none means the configured ones", () => {
    assert.equal(parseCheckBoards(["--refresh"], ["a"]), null);
    assert.deepEqual(parseCheckBoards(["--check-boards"], ["linear", "vercel"]), ["linear", "vercel"]);
    assert.deepEqual(parseCheckBoards(["--check-boards", "Resend", "cal,n8n", "--refresh"], []), ["resend", "cal", "n8n"]);
    assert.deepEqual(parseCheckBoards(["--check-boards", "dub", "dub"], []), ["dub"]);
    assert.throws(() => parseCheckBoards(["--check-boards", "../etc"], []), /not a board slug/);
  });
  test("reports per platform which slugs return jobs", async () => {
    const gh = sample("greenhouse");
    const ashby = sample("ashby");
    const get = async (url: string) => {
      if (url === boardUrl("greenhouse", "vercel")) return gh;
      if (url === boardUrl("ashby", "linear")) return ashby;
      if (url === boardUrl("ashby", "empty")) return { jobs: [] };
      if (url === boardUrl("lever", "broken")) throw new Error("HTTP 500 for x");
      throw new Error(`HTTP 404 for ${url}`);
    };
    const results = await checkBoards(["vercel", "linear", "empty", "broken"], get);
    assert.equal(results.length, 12);
    const status = (slug: string, platform: string) => results.find((r) => r.slug === slug && r.platform === platform)!.status;
    assert.equal(status("vercel", "greenhouse"), "jobs");
    assert.equal(status("vercel", "ashby"), "not found");
    assert.equal(status("linear", "ashby"), "jobs");
    assert.equal(status("empty", "ashby"), "empty");
    assert.equal(status("broken", "lever"), "error");
    const report = formatBoardReport(results);
    assert.match(report, /OK {2}vercel +greenhouse \(\d+ jobs, \d+ remote\)/);
    assert.match(report, /-- {2}broken +lever ERROR HTTP 500/);
    assert.match(report, /greenhouse: \["vercel"\]/);
    assert.match(report, /ashby: \["linear"\]/);
  });
});

describe("review file", () => {
  const now = new Date("2026-11-30T12:00:00Z");
  const base: Job = {
    source: "Himalayas",
    company: "Acme",
    title: "Backend Developer",
    url: "https://himalayas.app/x",
    postedAt: new Date("2026-11-27T12:00:00Z"),
    locationText: "Worldwide",
    description: "2 years of experience. Strong Python. Fluent German required. Launching in March 2025.",
    salary: null,
    employmentType: "Full Time",
    workplace: "remote",
    tags: [],
    sourceSeniority: [],
  };

  test("shows company, title, source, verdict, every reason and note, posted date and link", () => {
    const j = classify(base, now);
    const md = toReviewMarkdown([{ ...j, eligibility: { ...j.eligibility, verdict: "Check" } }], now);
    const row = md.split("\n").find((l) => l.startsWith("| 1 |"))!;
    for (const text of [
      "Acme",
      "Backend Developer",
      "Himalayas",
      "**Check**",
      "location says Worldwide",
      "stretch: asks 2 years",
      "requires German",
      "Python-heavy",
      "possibly an old repost",
      "posted 3 days ago (2026-11-27)",
      "https://himalayas.app/x",
    ]) {
      assert.ok(row.includes(text), `missing ${text}`);
    }
    assert.match(md, /\| # \| Company \| Role \| Source \| Verdict \| Reasons and notes \| Level \| Posted \| Link \|/);
  });
  test("long evidence (Himalayas country lists) is shortened", () => {
    const j = classify({ ...base, locationText: Array(60).fill("Kosovo").join(", ") }, now);
    const row = toReviewMarkdown([j], now).split("\n").find((l) => l.startsWith("| 1 |"))!;
    assert.ok(row.includes("…"));
    assert.ok(row.length < 900);
  });
});
