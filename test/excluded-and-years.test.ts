// Tests for: excluded companies (excludedCompanies in config.local.json) and years that are
// about the company, its product or clients, not the candidate.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, test } from "node:test";
import { levelDrop, yearsAsked } from "../src/classify.ts";
import { loadLocalConfig } from "../src/config.ts";
import { toDroppedMarkdown } from "../src/dropped.ts";
import { excludedCompanyMatch, runPipeline } from "../src/pipeline.ts";
import type { Job } from "../src/types.ts";

const NOW = new Date("2026-12-04T12:00:00Z");
const AGE = { maxAgeDays: 30, boardSources: ["Ashby"] as Job["source"][], boardMaxAgeDays: 90 };
const GOOD = "We build with TypeScript, React and Node.js on PostgreSQL.";

let n = 0;
function job(overrides: Partial<Job>): Job {
  n++;
  return {
    source: "Himalayas",
    company: `Co ${n}`,
    title: "Junior Full Stack Developer",
    url: `https://example.com/jobs/${n}`,
    postedAt: new Date("2026-12-01T00:00:00Z"),
    locationText: "Worldwide",
    description: GOOD,
    salary: null,
    employmentType: "full_time",
    workplace: "remote",
    tags: [],
    sourceSeniority: [],
    ...overrides,
  };
}

describe("excluded companies", () => {
  test("loaded from config.local.json; empty without the file", () => {
    const dir = mkdtempSync(join(tmpdir(), "job-scout-local-"));
    try {
      const file = pathToFileURL(join(dir, "config.local.json"));
      assert.deepEqual(loadLocalConfig(file), { excludedCompanies: [] });
      writeFileSync(file, JSON.stringify({ excludedCompanies: ["Zentrova"] }));
      assert.deepEqual(loadLocalConfig(file), { excludedCompanies: ["Zentrova"] });
      writeFileSync(file, "{}");
      assert.deepEqual(loadLocalConfig(file), { excludedCompanies: [] });
      writeFileSync(file, JSON.stringify({ excludedCompanies: "Zentrova" }));
      assert.throws(() => loadLocalConfig(file), /must be a list/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the example file is valid and names a made-up company", () => {
    const example = loadLocalConfig(new URL("../config.local.example.json", import.meta.url));
    assert.deepEqual(example.excludedCompanies, ["Example Corp"]);
  });

  test("any case, with suffixes like Ltd; whole words only", () => {
    const list = ["Zentrova"];
    for (const name of ["Zentrova", "zentrova", "ZENTROVA", "Zentrova Ltd", "Zentrova Ltd.", "Zentrova Group Limited"]) {
      assert.equal(excludedCompanyMatch(name, list), "Zentrova", name);
    }
    for (const name of ["Zentrovaland Inc", "Acme", ""]) assert.equal(excludedCompanyMatch(name, list), null, name);
  });

  test("every Zentrova posting is dropped with 'excluded company' and listed in the dropped file", () => {
    const jobs = [
      job({ company: "Zentrova", title: "Frontend Engineer" }),
      job({ company: "Zentrova Ltd", title: "Junior Software Engineer" }),
      job({ company: "Acme", title: "Frontend Engineer" }),
    ];
    const { kept, dropped } = runPipeline(jobs, NOW, { ...AGE, excludedCompanies: ["Zentrova"] });
    assert.deepEqual(kept.map((j) => j.company), ["Acme"]);
    assert.deepEqual(
      dropped.map((d) => [d.job.company, d.step, d.reason]),
      [
        ["Zentrova", "Excluded company", "excluded company"],
        ["Zentrova Ltd", "Excluded company", "excluded company"],
      ],
    );
    const md = toDroppedMarkdown({ fetched: 3, kept: 1, seen: [], dropped }, NOW);
    assert.match(md, /- 2 · Excluded company: excluded company/);
    assert.match(md, /Junior Software Engineer · Zentrova Ltd · .*excluded company/i);
  });

  test("more companies can be added to the list", () => {
    const { kept, dropped } = runPipeline([job({ company: "Other Corp" })], NOW, {
      ...AGE,
      excludedCompanies: ["Zentrova", "Other Corp"],
    });
    assert.equal(kept.length, 0);
    assert.equal(dropped[0]?.reason, "excluded company");
  });
});

describe("years about the company, product or clients don't count", () => {
  // A real "AI Engineer" description (names changed) that was dropped as
  // "asks for 3+ years".
  const MERGER =
    "VELTARA is the new name bringing Halvex and Orrin Clinical together, combining more than 25 years of experience in clinical development and real-world evidence. With over 500 experts across five continents, we are united by one purpose.";

  test("the merger sentence: no required years", () => {
    assert.deepEqual(yearsAsked(MERGER).required, []);
  });

  test("the merger 'AI Engineer' is not dropped for years", () => {
    assert.equal(levelDrop({ title: "AI Engineer", description: `${MERGER}\n${GOOD}`, sourceSeniority: [] }), null);
  });

  test("other company / product / client years are left out", () => {
    for (const text of [
      "Acme is a company with 25 years of history in logistics.",
      "Founded in Berlin, the firm brings together 30 years of experience in fintech.",
      "Our platform has been trusted by clients for 15 years of continuous growth.",
      "The product has been used by hospitals for 12 years.",
      "Our clients have 20 years of experience in retail.",
      "For 10 years of innovation, Acme has led the market.",
    ]) {
      assert.deepEqual(yearsAsked(text).required, [], text);
    }
  });

  test("years about the candidate still count", () => {
    const cases: [string, number][] = [
      ["5+ years of experience with React.", 5],
      ["- 3 years in fintech", 3],
      ["You have at least 4 years of experience building products.", 4],
      ["We are looking for someone with 3+ years of experience.", 3],
      ["The role requires 6 years of professional software development.", 6],
      ["Join our team: at least 2 years with TypeScript.", 2],
      ["Experience: 4+ years building our kind of platform.", 4],
    ];
    for (const [text, years] of cases) {
      assert.deepEqual(yearsAsked(text).required.map((y) => y.n), [years], text);
    }
  });

  test("company years next to candidate years: only the candidate's count", () => {
    const text = `${MERGER}\nRequirements:\n- 2+ years of experience with TypeScript`;
    assert.deepEqual(yearsAsked(text).required.map((y) => y.n), [2]);
  });
});
