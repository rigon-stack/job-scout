import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { classifyRole, levelDrop } from "../src/classify.ts";
import { toTrackerRow, TRACKER_COLUMNS } from "../src/csv.ts";
import { toDroppedMarkdown } from "../src/dropped.ts";
import { checkAllOpen, checkOpen, type FetchFn } from "../src/openCheck.ts";
import { runPipeline } from "../src/pipeline.ts";
import { toReviewMarkdown } from "../src/review.ts";
import { skipSeen } from "../src/seen.ts";
import type { Job } from "../src/types.ts";

const NOW = new Date("2026-12-04T12:00:00Z");
const AGE = { maxAgeDays: 30, boardSources: ["Ashby"] as Job["source"][], boardMaxAgeDays: 90 };
const GOOD = "We build with TypeScript, React and Node.js on PostgreSQL.";

let n = 0;
function job(overrides: Partial<Job>): Job {
  n++;
  return {
    source: "Remotive",
    company: `Co ${n}`,
    title: "Junior Full Stack Developer",
    url: `https://example.com/jobs/${n}`,
    postedAt: new Date("2026-12-01T00:00:00Z"),
    locationText: "Worldwide",
    description: GOOD,
    salary: null,
    employmentType: "full_time",
    workplace: "remote",
    // A unique id that survives every copy the pipeline makes.
    tags: [`id-${n}`],
    sourceSeniority: [],
    ...overrides,
  };
}
const idOf = (j: Job) => j.tags.find((t) => t.startsWith("id-"))!;

describe("dropped file: no posting disappears without a line", () => {
  const first = job({ url: "https://example.com/dup" });
  const sample: Job[] = [
    first,
    job({ url: "https://www.example.com/dup/?utm_source=x", title: "Other" }), // duplicate URL
    job({ postedAt: new Date("2026-09-01T00:00:00Z") }), // too old
    job({ description: `${GOOD} This is a future position.` }), // not an opening (description)
    job({ locationText: "Remote - United States" }), // not eligible
    job({ title: "Senior Software Engineer" }), // level: title
    job({ title: "Software Engineer", description: `${GOOD} 5+ years of experience required.` }), // level: years
    job({ title: "Product Designer" }), // role: excluded
    job({ title: "Release Manager Assistant", description: GOOD }), // level: Manager
    job({ title: "Backend Developer", description: "Go and Rust." }), // in my lane: kept as Check, no core stack
    job({ title: "Full Stack Developer", employmentType: "part_time" }), // employment
    job({ source: "Ashby", company: "Same", title: "Full Stack Developer", url: "https://a.com/1" }),
    job({ source: "Ashby", company: "Same", title: "Full Stack Developer", url: "https://a.com/2" }), // 2nd region
    job({ title: "Software Engineer - Talent Pool" }), // kept as Check
    job({ company: "Seen Co", title: "Frontend Developer" }), // kept, then skipped as seen
    job({ title: "Frontend Engineer" }), // kept
  ];

  test("fetched = kept + dropped + seen, and every posting is in exactly one of them", () => {
    const { kept, dropped } = runPipeline(sample, NOW, AGE);
    const { fresh, seen } = skipSeen(kept, [{ company: "Seen Co", role: "Frontend Developer", link: "" }]);
    assert.equal(sample.length, fresh.length + dropped.length + seen.length);
    assert.ok(dropped.length >= 10, `only ${dropped.length} dropped`);
    assert.equal(seen.length, 1);
    const ids = [...fresh, ...seen, ...dropped.map((d) => d.job)].map(idOf).sort();
    assert.deepEqual(ids, sample.map(idOf).sort());
    for (const d of dropped) assert.ok(d.reason && d.detail, `empty reason for ${d.job.title}`);
  });

  test("the markdown has the totals, a count per reason and one line per drop", () => {
    const { kept, dropped } = runPipeline(sample, NOW, AGE);
    const { fresh, seen } = skipSeen(kept, [{ company: "Seen Co", role: "Frontend Developer", link: "" }]);
    const md = toDroppedMarkdown({ fetched: sample.length, kept: fresh.length, seen, dropped }, NOW);
    assert.match(md, new RegExp(`Fetched: ${sample.length}\\b`));
    assert.match(md, new RegExp(`Dropped by filters: ${dropped.length}\\b`));
    assert.match(md, /Skipped as seen in an earlier review: 1\b/);
    assert.match(md, /- 1 · Remotive/); // seen: source breakdown only
    assert.doesNotMatch(md, /Counts don't add up/);
    assert.match(md, /Senior Software Engineer · .* · title: Senior · /);
    assert.match(md, /required years: 5 \("5\+ years of experience"\)/);
    assert.match(md, /Product Designer · .* · title: Designer · /);
    assert.match(md, /### Level: title says Senior/);
    const lines = md.split("\n").filter((l) => l.startsWith("- ") && l.includes("https://"));
    assert.equal(lines.length, dropped.length);
    assert.ok(!md.includes("Seen Co"), "seen postings get no line of their own");
  });
});

describe("title-only drops only for always-drop words", () => {
  const run = (title: string, description = GOOD) => runPipeline([job({ title, description })], NOW, AGE);

  test("'Senior Software Engineer' is dropped, and so is 'Sr. Software Engineer'", () => {
    assert.equal(run("Senior Software Engineer").kept.length, 0);
    assert.deepEqual(levelDrop({ title: "Sr. Software Engineer", description: "", sourceSeniority: [] })?.detail, "title: Sr");
    assert.equal(run("Sr. Software Engineer").kept.length, 0);
  });

  test("'Director' in the title is an always-drop word (whole word only)", () => {
    assert.equal(run("Software Engineering Director").kept.length, 0);
    assert.equal(levelDrop({ title: "Software Engineering Director", description: "", sourceSeniority: [] })?.detail, "title: Director");
    assert.equal(levelDrop({ title: "Director of Engineering", description: "", sourceSeniority: [] })?.reason, "title says Director");
    assert.equal(levelDrop({ title: "Directory Services Engineer", description: "", sourceSeniority: [] }), null);
  });

  test("'Software Engineer – Talent Pool' is kept as Check with a note", () => {
    const { kept } = run("Software Engineer – Talent Pool");
    assert.equal(kept.length, 1);
    assert.equal(kept[0]!.eligibility.verdict, "Check");
    assert.ok(kept[0]!.flags.some((f) => f.reason === "talent pool, read in full"));
    assert.match(toTrackerRow(kept[0]!, NOW)[TRACKER_COLUMNS.indexOf("Notes")]!, /Check: talent pool, read in full/);
  });

  test("'Software Engineer II' is kept as Check", () => {
    const { kept } = run("Software Engineer II");
    assert.equal(kept.length, 1);
    assert.equal(kept[0]!.eligibility.verdict, "Check");
  });

  test("'Experienced Software Engineer' is kept as Check with an unclear-level note", () => {
    const { kept } = run("Experienced Software Engineer");
    assert.equal(kept.length, 1);
    assert.equal(kept[0]!.eligibility.verdict, "Check");
    assert.ok(kept[0]!.flags.some((f) => f.reason === "unclear level word in title: Experienced, read in full"));
  });

  test("'Founding Engineer' is kept (years decide)", () => {
    assert.equal(run("Founding Engineer").kept.length, 1);
    assert.equal(run("Founding Engineer", `${GOOD} 4+ years of experience.`).kept.length, 0);
  });

  test("'Leadership Tools Engineer' is not dropped (whole-word 'lead' only)", () => {
    assert.equal(levelDrop({ title: "Leadership Tools Engineer", description: "", sourceSeniority: [] }), null);
    assert.equal(run("Leadership Tools Engineer").kept.length, 1);
    assert.equal(levelDrop({ title: "Tech Lead", description: "", sourceSeniority: [] })?.detail, "title: Lead");
  });
});

describe("still-open check", () => {
  const page = (text: string) => `<html><head><script>var x = 1;</script></head><body><p>${text}</p></body></html>`;
  const longText = "We are hiring a junior engineer to build our product with TypeScript and React. ".repeat(5);
  const mock =
    (status: number, body = "", extra: { redirectedTo?: string } = {}): FetchFn =>
    async () => {
      const res = new Response(status === 204 ? null : body, { status });
      if (extra.redirectedTo) {
        Object.defineProperty(res, "redirected", { value: true });
        Object.defineProperty(res, "url", { value: extra.redirectedTo });
      }
      return res;
    };
  const check = (fetchFn: FetchFn, url = "https://jobs.example.com/acme/123", timeoutMs = 1000) =>
    checkOpen(url, { fetchFn, timeoutMs });

  test("200 with the posting is open", async () => {
    assert.equal((await check(mock(200, page(longText)))).status, "open");
  });

  test("404 and 410 are closed", async () => {
    assert.deepEqual(await check(mock(404)), { status: "closed", detail: "HTTP 404" });
    assert.equal((await check(mock(410))).status, "closed");
  });

  test("200 saying 'no longer accepting applications' is closed", async () => {
    const r = await check(mock(200, page(`${longText} This job is No Longer Accepting Applications.`)));
    assert.deepEqual(r, { status: "closed", detail: 'page says "no longer accepting applications"' });
  });

  test("a timeout is unknown", async () => {
    const hang: FetchFn = (_url, init) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)));
    const r = await check(hang, undefined, 30);
    assert.equal(r.status, "unknown");
    assert.match(r.detail, /timeout/);
  });

  test("403 and 429 are unknown", async () => {
    assert.deepEqual(await check(mock(403)), { status: "unknown", detail: "HTTP 403" });
    assert.equal((await check(mock(429))).status, "unknown");
  });

  test("a redirect to a generic careers page is unknown", async () => {
    const r = await check(mock(200, page(longText), { redirectedTo: "https://acme.com/careers" }));
    assert.equal(r.status, "unknown");
    const gh = await check(mock(200, page(longText), { redirectedTo: "https://job-boards.greenhouse.io/acme?error=true" }));
    assert.equal(gh.status, "unknown");
  });

  test("a JS-only page with no readable text is unknown", async () => {
    const r = await check(mock(200, '<html><body><div id="root"></div><script>render()</script></body></html>'));
    assert.deepEqual(r, { status: "unknown", detail: "no readable text (JS-only page)" });
  });

  test("checkAllOpen keeps order, sends a normal User-Agent and never drops a posting", async () => {
    const seenUa: string[] = [];
    const fetchFn: FetchFn = async (url, init) => {
      seenUa.push(new Headers(init.headers).get("User-Agent") ?? "");
      return url.endsWith("/2") ? new Response("", { status: 404 }) : new Response(page(longText), { status: 200 });
    };
    const { kept } = runPipeline(
      [job({ url: "https://a.example.com/1" }), job({ url: "https://b.example.com/2" }), job({ url: "https://a.example.com/3" })],
      NOW,
      AGE,
    );
    const checked = await checkAllOpen(kept, { fetchFn, hostDelayMs: 0 });
    assert.deepEqual(checked.map((j) => j.url), kept.map((j) => j.url));
    assert.deepEqual(checked.map((j) => j.open?.status), kept.map((j) => (j.url.endsWith("/2") ? "closed" : "open")));
    assert.ok(seenUa.every((ua) => ua.startsWith("Mozilla/5.0")));

    const md = toReviewMarkdown(checked, NOW);
    assert.match(md, /## Closed \(still-open check\): 1\n\n- #\d+ .* · HTTP 404 · https:\/\/b\.example\.com\/2/);
    assert.match(md, /## Unknown \(still-open check\): 0/);
    const csvOpen = checked.map((j) => toTrackerRow(j, NOW)[TRACKER_COLUMNS.indexOf("Open")]);
    assert.ok(csvOpen.includes("closed (HTTP 404)"));
  });
});

describe("Role step: general applications and titles outside my usual lane are Check", () => {
  const run = (title: string, description = GOOD) => runPipeline([job({ title, description })], NOW, AGE);
  const notes = (title: string) => run(title).kept[0]?.flags.map((f) => f.reason) ?? [];
  const expectCheck = (title: string, note: string) => {
    const { kept } = run(title);
    assert.equal(kept.length, 1, `${title} was dropped`);
    assert.equal(kept[0]!.eligibility.verdict, "Check", title);
    assert.ok(notes(title).includes(note), `${title}: ${notes(title).join("; ")}`);
  };
  const GENERAL = "general application, read in full";
  const OUTSIDE = "title outside my usual lane, read in full";

  test("general-application titles are Check even when Role would drop them", () => {
    for (const t of [
      "Found no open roles? Apply here!",
      "Don't see what you're looking for? (Technology)",
      "Don’t see what you’re looking for?",
      "Findest du deinen Traumjob nicht? Dann schick uns eine Spontan-Bewerbung",
      "Open Application",
      "General Application - Engineering",
    ]) {
      assert.equal(classifyRole({ title: t, description: "" }).decision, "check", t);
      expectCheck(t, GENERAL);
    }
  });

  test("forward deployed / deployment / delivery engineer", () => {
    for (const t of ["Forward Deployed Engineer", "Forward Deployment Engineer", "Multigres Deployment Engineer", "Delivery Engineer, ML, EMEA"]) {
      expectCheck(t, OUTSIDE);
    }
  });

  test("solutions engineer, but not with sales / pre-sales", () => {
    expectCheck("Solutions Engineer (EMEA)", OUTSIDE);
    expectCheck("AWS Cloud Solutions Engineer (all genders)", OUTSIDE);
    assert.equal(classifyRole({ title: "Pre-Sales Solutions Engineer (EU)", description: GOOD }).decision, "drop");
    assert.equal(classifyRole({ title: "Sales Solutions Engineer", description: GOOD }).decision, "drop");
    assert.equal(run("Pre-Sales Solutions Engineer (EU)").kept.length, 0);
  });

  test("'Sales Engineer' is still dropped", () => {
    assert.equal(classifyRole({ title: "Sales Engineer, EMEA", description: GOOD }).reason, "excluded: sales / account mgmt");
    assert.equal(run("Sales Engineer, EMEA").kept.length, 0);
  });

  test("AI automation / AI orchestrator / applied AI", () => {
    expectCheck("AI Automation Expert (n8n / Make / Zapier / AI Agents)", OUTSIDE);
    expectCheck("AI Orchestrator (AI Product Builder)", OUTSIDE);
    expectCheck("Applied AI Product Associate, Technical", OUTSIDE);
  });

  test("developer advocate", () => {
    expectCheck("Developer Advocate", OUTSIDE);
  });

  test("junior ML engineer only with 'junior'", () => {
    expectCheck("Junior Machine Learning Engineer", OUTSIDE);
    expectCheck("Junior ML Engineer", OUTSIDE);
    assert.equal(classifyRole({ title: "Machine Learning Engineer", description: GOOD }).reason, "excluded: data science / ML research");
    assert.equal(run("Machine Learning Engineer").kept.length, 0);
    assert.equal(run("ML Engineer").kept.length, 0);
  });

  test("never Eligible, even with an open location; the location reason is kept", () => {
    const { kept } = run("Solutions Engineer");
    assert.equal(kept[0]!.eligibility.verdict, "Check");
    assert.equal(kept[0]!.eligibility.reason, "location says Worldwide");
  });

  test("titles already in my lane are unchanged", () => {
    assert.equal(classifyRole({ title: "Junior Full Stack Developer", description: "" }).decision, "keep");
    assert.equal(run("Junior Full Stack Developer").kept[0]!.eligibility.verdict, "Eligible");
  });
});

describe("Stack rule: skipped only for postings with a Role-step Check note", () => {
  const NO_STACK = "We work with Go, Kubernetes and AWS.";
  const run = (title: string) => runPipeline([job({ title, description: NO_STACK })], NOW, AGE);

  test("a Role-noted posting with no core stack stays Check with 'no core stack listed'", () => {
    for (const [title, note] of [
      ["Forward Deployed Engineer", "title outside my usual lane, read in full"],
      ["Solutions Engineer (EMEA)", "title outside my usual lane, read in full"],
      ["Junior Machine Learning Engineer", "title outside my usual lane, read in full"],
      ["Don't see what you're looking for? (Technology)", "general application, read in full"],
    ] as const) {
      const { kept, dropped } = run(title);
      assert.equal(kept.length, 1, `${title} was dropped: ${dropped[0]?.reason}`);
      assert.equal(kept[0]!.eligibility.verdict, "Check");
      const reasons = kept[0]!.flags.map((f) => f.reason);
      assert.ok(reasons.includes(note), `${title}: ${reasons.join("; ")}`);
      assert.ok(reasons.includes("no core stack listed"), `${title}: ${reasons.join("; ")}`);
    }
  });

  test("a Role-noted posting WITH a core stack gets no extra note", () => {
    const { kept } = runPipeline([job({ title: "Solutions Engineer", description: GOOD })], NOW, AGE);
    assert.ok(!kept[0]!.flags.some((f) => f.reason === "no core stack listed"));
  });

  test("titles in my lane are never dropped by Stack: Check with 'no core stack listed'", () => {
    for (const title of [
      "Backend Developer",
      "Junior Full Stack Developer",
      "Frontend Engineer",
      "Product Engineer",
      "Software Developer",
      "AI Engineer",
    ]) {
      const { kept, dropped } = run(title);
      assert.equal(kept.length, 1, `${title} was dropped: ${dropped[0]?.step} ${dropped[0]?.reason}`);
      assert.equal(kept[0]!.eligibility.verdict, "Check", title);
      assert.ok(kept[0]!.flags.some((f) => f.reason === "no core stack listed"), title);
    }
  });

  test("an in-lane title WITH a core stack is unchanged (Eligible, no extra note)", () => {
    const { kept } = runPipeline([job({ title: "Junior Full Stack Developer", description: GOOD })], NOW, AGE);
    assert.equal(kept[0]!.eligibility.verdict, "Eligible");
    assert.ok(!kept[0]!.flags.some((f) => f.reason === "no core stack listed"));
  });

  test("titles out of my lane are still dropped by Role, not rescued by the Stack change", () => {
    const { kept, dropped } = run("Release Engineer");
    assert.equal(kept.length, 0);
    assert.equal(dropped[0]?.step, "Role");
  });
});

describe("Level: a source seniority label alone never drops", () => {
  const run = (title: string, sourceSeniority: string[], description = GOOD) =>
    runPipeline([job({ source: "Himalayas", title, sourceSeniority, description })], NOW, AGE);

  test("Senior / Director / Executive / Manager labels are kept as Check with a note", () => {
    for (const label of ["Senior", "Director", "Executive", "Mid-level, Manager", "Mid-level, Senior"]) {
      const { kept, dropped } = run("Full Stack Developer", [label]);
      assert.equal(kept.length, 1, `${label}: ${dropped[0]?.reason}`);
      assert.equal(kept[0]!.eligibility.verdict, "Check");
      const note = `source label says ${label}, title and years don't; read in full`;
      assert.ok(kept[0]!.flags.some((f) => f.reason === note), kept[0]!.flags.map((f) => f.reason).join("; "));
    }
  });

  test("title words and required years still drop, whatever the label", () => {
    assert.equal(run("Senior Full Stack Developer", ["Senior"]).dropped[0]?.detail, "title: Senior");
    const years = run("Full Stack Developer", ["Senior"], `${GOOD} 5+ years of experience required.`);
    assert.equal(years.kept.length, 0);
    assert.match(years.dropped[0]!.detail, /^required years: 5/);
  });

  test("no note without a senior label", () => {
    const { kept } = run("Full Stack Developer", ["Entry-level"]);
    assert.ok(!kept[0]!.flags.some((f) => f.reason.startsWith("source label says")));
  });
});
