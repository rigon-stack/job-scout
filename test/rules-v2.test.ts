// Tests for: no-level keep, years threshold 3 + stretch, Founding titles,
// Kosovo on-site/hybrid, required languages, Python-heavy, stale postings.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  classifyEligibility,
  languageFlags,
  levelDropReason,
  levelFlag,
  pythonHeavyFlag,
  reviewFlags,
  staleFlag,
} from "../src/classify.ts";
import { config } from "../src/config.ts";
import { runPipeline } from "../src/pipeline.ts";
import type { Job, Workplace } from "../src/types.ts";

function job(overrides: Partial<Job>): Job {
  return {
    source: "Remotive",
    company: "Acme",
    title: "Full Stack Developer",
    url: "https://example.com/jobs/1",
    postedAt: new Date("2026-11-28T00:00:00Z"),
    locationText: "Worldwide",
    description: "We use TypeScript, React and Node.js.",
    salary: null,
    employmentType: "full_time",
    workplace: "remote",
    tags: [],
    sourceSeniority: [],
    ...overrides,
  };
}

const NOW = new Date("2026-11-30T12:00:00Z");
const drop = (title: string, description = "", sourceSeniority: string[] = []) =>
  levelDropReason({ title, description, sourceSeniority });
const flag = (title: string, description = "", sourceSeniority: string[] = []) =>
  levelFlag({ title, description, sourceSeniority })?.reason ?? null;

describe("1. no level stated: kept as Check", () => {
  test("no level label and no years: kept, flagged 'no level or years stated'", () => {
    assert.equal(drop("Product Engineer", "TypeScript and React"), null);
    assert.equal(flag("Product Engineer", "TypeScript and React"), "no level or years stated");
  });
  test("a clear junior level needs no flag", () => {
    assert.equal(flag("Junior Developer"), null);
    assert.equal(flag("Frontend Engineer", "", ["Entry-level"]), null);
    assert.equal(flag("Software Engineer", "1+ years preferred"), null);
  });
  test("mid-level with no years, or only preferred years above 1, is flagged too", () => {
    assert.equal(flag("Mid-level Developer"), "mid-level, no years stated");
    assert.equal(flag("Full Stack Developer", "", ["Mid-level"]), "mid-level, no years stated");
    assert.equal(flag("Software Engineer", "3+ years preferred"), "only preferred years stated (3+)");
  });
  test("the posting reaches the review file as Check with that reason", () => {
    const { kept } = runPipeline([job({ title: "Full Stack Developer" })], NOW, config);
    assert.equal(kept.length, 1);
    assert.equal(kept[0]!.eligibility.verdict, "Check");
    assert.deepEqual(kept[0]!.flags.map((f) => f.reason), ["no level or years stated"]);
  });
});

describe("2. years threshold from config (levelDropFromYears = 3)", () => {
  test("config holds the threshold", () => {
    assert.equal(config.levelDropFromYears, 3);
    assert.equal(config.levelStretchFromYears, 1.5);
  });
  test("under 3 required years is kept, 3+ is dropped", () => {
    assert.equal(drop("Developer", "2+ years of experience with React"), null);
    assert.equal(drop("Developer", "2.5 years of experience"), null);
    assert.equal(drop("Developer", "3+ years of experience with React"), "asks for 3+ years");
    assert.equal(drop("Junior Developer", "Minimum of three (3) years of experience"), "asks for 3+ years");
    assert.equal(drop("Developer", "36 months of experience with React"), "asks for 3+ years");
  });
  test("still only REQUIRED years count, and a range's lower bound counts", () => {
    assert.equal(drop("Developer", "5+ years of experience preferred"), null);
    assert.equal(drop("Developer", "2-4 years of experience"), null);
    assert.equal(drop("Developer", "3-5 years of experience"), "asks for 3+ years");
    assert.equal(flag("Developer", "2-4 years of experience"), "stretch: asks 2 years");
  });
  test("kept postings asking 1.5+ years get 'stretch: asks N years'", () => {
    assert.equal(flag("Developer", "1.5 years of experience with React"), "stretch: asks 1.5 years");
    assert.equal(flag("Developer", "18 months of experience with React"), "stretch: asks 1.5 years");
    assert.equal(flag("Junior Developer", "2+ years of experience"), "stretch: asks 2 years");
    assert.equal(flag("Developer", "1+ years of experience"), null);
    assert.equal(flag("Developer", "1-3 years of experience"), null, "lower bound 1 is under 1.5");
  });
  test("a stretch posting is Check in the pipeline", () => {
    const { kept } = runPipeline([job({ description: "2+ years of experience with TypeScript and Node.js" })], NOW, config);
    assert.equal(kept[0]!.eligibility.verdict, "Check");
    assert.equal(kept[0]!.flags[0]!.reason, "stretch: asks 2 years");
  });
});

describe("3. Founding titles are decided by the years", () => {
  test("Founding Engineer is no longer an always-drop title", () => {
    assert.equal(drop("Founding Engineer", "1+ years of experience with TypeScript"), null);
    assert.equal(drop("Founding Full Stack Engineer", "2 years of experience"), null);
    assert.equal(drop("Founding Engineer", "4+ years of experience"), "asks for 3+ years");
    assert.equal(flag("Founding Engineer"), "no level or years stated");
  });
  test("senior/sr, lead, staff, principal, head and manager still always drop", () => {
    for (const t of ["Senior Engineer", "Sr. Developer", "Tech Lead", "Staff Engineer", "Principal Engineer", "Head of Engineering", "Engineering Manager", "Senior Founding Engineer"]) {
      assert.match(drop(t, "1 year of experience") ?? "", /^title says/, t);
    }
  });
});

describe("4. on-site and hybrid only in Kosovo", () => {
  const e = (locationText: string, workplace: Workplace = "unknown", description = "") =>
    classifyEligibility({ title: "Full Stack Developer", locationText, workplace, description });

  test("'Pristina (On-site)' is kept as on-site in Kosovo", () => {
    const r = e("Pristina (On-site)");
    assert.equal(r.verdict, "Eligible");
    assert.equal(r.reason, "on-site in Kosovo");
    assert.equal(r.workSetup, "On-site");
  });
  test("'Hybrid - Prishtina, Kosovo' is kept as hybrid in Kosovo", () => {
    const r = e("Hybrid - Prishtina, Kosovo");
    assert.equal(r.verdict, "Eligible");
    assert.equal(r.reason, "hybrid in Kosovo");
    assert.equal(r.workSetup, "Hybrid");
  });
  test("'Hybrid - Berlin' is dropped", () => {
    const r = e("Hybrid - Berlin");
    assert.equal(r.verdict, "Not eligible");
    assert.equal(r.reason, "hybrid");
  });
  test("API workplace field + Kosovo city, any spelling", () => {
    for (const loc of ["Prishtinë", "Priština", "Prizren, Kosovo", "Gjakova", "Peja", "Ferizaj", "Kosova"]) {
      assert.equal(e(loc, "onsite").verdict, "Eligible", loc);
    }
    for (const loc of ["Berlin", "Tirana, Albania", "Belgrade", "Skopje", "London"]) {
      assert.equal(e(loc, "onsite").verdict, "Not eligible", loc);
      assert.equal(e(loc, "hybrid").verdict, "Not eligible", loc);
    }
  });
  test("remote postings still need to be open to Kosovo (unchanged)", () => {
    assert.equal(e("Remote - Europe", "remote").verdict, "Eligible");
    assert.equal(e("Remote - United States", "remote").verdict, "Not eligible");
    assert.equal(e("Remote - Prishtina", "remote").verdict, "Eligible");
  });
  test("a Kosovo office with a description red flag is Check", () => {
    const r = e("Prishtina (Hybrid)", "unknown", "You must be authorized to work in the US.");
    assert.equal(r.verdict, "Check");
  });
});

describe("5. required languages other than English/Albanian", () => {
  const langs = (d: string) => languageFlags(d).map((f) => f.reason);

  test("required fluency is flagged with the language", () => {
    assert.deepEqual(langs("Fluent German required."), ["requires German"]);
    assert.deepEqual(langs("You are a native Polish speaker."), ["requires Polish"]);
    assert.deepEqual(langs("Fluent in English and French."), ["requires French"]);
    assert.deepEqual(langs("Languages: German (C1) and English."), ["requires German"]);
    assert.deepEqual(langs("Dutch is required for this role."), ["requires Dutch"]);
    assert.deepEqual(langs("You must speak Spanish with customers."), ["requires Spanish"]);
    assert.deepEqual(langs("Excellent command of Italian."), ["requires Italian"]);
    assert.deepEqual(langs("Sehr gute Deutschkenntnisse in Wort und Schrift."), ["requires German"]);
    assert.deepEqual(langs("Fluent German and native Polish."), ["requires German", "requires Polish"]);
  });
  test("found on the run of 2026-11-30: 'required' beats a misread heading; titles count", () => {
    const d = "Nice to Have\n- Experience with ELK\nSoft Skills\n- Clear communication.\nLanguage Requirements\nFluent / near-native French is required.";
    assert.deepEqual(langs(d), ["requires French"]);
    assert.deepEqual(languageFlags("", "Full Stack Java / Angular Developer with French").map((f) => f.reason), ["requires French"]);
    assert.deepEqual(languageFlags("", "Customer Engineer (Arabic speaking)").map((f) => f.reason), ["requires Arabic"]);
    assert.deepEqual(languageFlags("", "Senior Engineer with Python").map((f) => f.reason), []);
  });
  test("one optional language doesn't make the required one optional", () => {
    assert.deepEqual(langs("Fluent German required, Spanish an advantage."), ["requires German"]);
    assert.deepEqual(langs("Fluent German required, Spanish is a plus."), ["requires German"]);
  });
  test("nice-to-have languages are not flagged", () => {
    for (const d of [
      "German is a plus.",
      "Fluent German is nice to have.",
      "Speaking French would be an advantage.",
      "Nice to have:\n- Fluent Dutch",
      "Bonus: native Spanish speaker.",
      "Gute Deutschkenntnisse von Vorteil.",
    ]) {
      assert.deepEqual(langs(d), [], d);
    }
  });
  test("English, Albanian and non-language words are not flagged", () => {
    for (const d of [
      "Fluent English required.",
      "Native Albanian speaker.",
      "A strong eye for polish and detail.",
      "React Native experience; strong TypeScript.",
      "Cloud-native German infrastructure provider.",
    ]) {
      assert.deepEqual(langs(d), [], d);
    }
  });
});

describe("6. Python-heavy", () => {
  const py = (description: string, title = "Backend Engineer") => pythonHeavyFlag({ title, description })?.reason ?? null;

  test("strong Python as the main requirement without TypeScript/Node is flagged", () => {
    assert.equal(py("Strong Python skills. Experience with PostgreSQL."), "Python-heavy");
    assert.equal(py("You are a Python expert."), "Python-heavy");
    assert.equal(py("3+ years of Python experience."), "Python-heavy");
    assert.equal(py("Our core stack is FastAPI and PostgreSQL."), "Python-heavy");
    assert.equal(py("We build with Django and React."), "Python-heavy");
    assert.equal(py("Work on our API.", "Python Developer"), "Python-heavy");
  });
  test("TypeScript/Node only as a plus still counts as Python-heavy", () => {
    assert.equal(py("Strong Python required. TypeScript is a plus."), "Python-heavy");
    assert.equal(py("Strong Python.\nNice to have:\n- Node.js"), "Python-heavy");
  });
  test("not flagged when TypeScript/Node is required, or Python is minor", () => {
    assert.equal(py("Strong Python and TypeScript."), null);
    assert.equal(py("Strong Python; you will also write Node.js services."), null);
    assert.equal(py("TypeScript and React. Python is a plus."), null);
    assert.equal(py("We use some Python scripts for data."), null);
    assert.equal(py("Strong Python.", "Full Stack Engineer (Node.js)"), null);
  });
});

describe("7. stale posting", () => {
  const stale = (d: string) => staleFlag(d, NOW)?.reason ?? null;

  test("a launch, deadline or start date in an earlier year is flagged", () => {
    assert.equal(stale("We are launching in April 2025."), "possibly an old repost");
    assert.equal(stale("Application deadline: 15 March 2025"), "possibly an old repost");
    assert.equal(stale("Start date: January 2024"), "possibly an old repost");
    assert.equal(stale("Starting in Q2 2025, you will lead the build."), "possibly an old repost");
  });
  test("this year, next year, and past company history are not flagged", () => {
    assert.equal(stale("We are launching in April 2027."), null);
    assert.equal(stale("Start date: December 2026"), null);
    assert.equal(stale("We launched in 2019 and grew 10x."), null);
    assert.equal(stale("Founded in 2015."), null);
  });
});

describe("review flags together", () => {
  test("every flag is listed and the job is Check", () => {
    const j = job({
      title: "Backend Developer",
      description: "2 years of experience. Strong Python. Fluent German required. Launching in March 2025.",
    });
    assert.deepEqual(
      reviewFlags(j, NOW).map((f) => f.reason),
      ["stretch: asks 2 years", "requires German", "Python-heavy", "possibly an old repost"],
    );
  });
  test("a job with no flags stays Eligible", () => {
    const { kept } = runPipeline([job({ title: "Junior Full Stack Developer" })], NOW, config);
    assert.equal(kept[0]!.eligibility.verdict, "Eligible");
    assert.deepEqual(kept[0]!.flags, []);
  });
});

describe("fix: Spanish-only postings and required Spanish", () => {
  const spanish =
    "Buscamos un desarrollador Full Stack para unirse a nuestro equipo. Trabajarás con TypeScript, React y Node.js " +
    "en el desarrollo de productos para los clientes de la empresa. Requisitos: experiencia con APIs, " +
    "conocimientos de PostgreSQL y ganas de aprender. Ofrecemos trabajo remoto, horario flexible y un " +
    "equipo que te apoya en tu crecimiento profesional. Es importante que te guste colaborar con las " +
    "personas del equipo de producto y que tengas buena comunicación.";
  test("a posting written mostly in Spanish is flagged 'requires Spanish'", () => {
    assert.deepEqual(languageFlags(spanish), [{ reason: "requires Spanish", detail: "posting is mostly in Spanish" }]);
    const { kept } = runPipeline([job({ title: "Junior Full Stack Developer", description: spanish })], NOW, config);
    assert.equal(kept[0]!.eligibility.verdict, "Check");
    assert.ok(kept[0]!.flags.some((f) => f.reason === "requires Spanish"));
  });
  test("required fluent Spanish is flagged, in English or in Spanish", () => {
    const reasons = (d: string) => languageFlags(d).map((f) => f.reason);
    assert.deepEqual(reasons("Requires fluent Spanish."), ["requires Spanish"]);
    assert.deepEqual(reasons("Bilingual English/Spanish."), ["requires Spanish"]);
    assert.deepEqual(reasons("Requisitos: español fluido."), ["requires Spanish"]);
    assert.deepEqual(reasons("Dominio del español."), ["requires Spanish"]);
  });
  test("English postings, and optional Spanish, are not flagged", () => {
    const english =
      "We are looking for a Full Stack Developer to join our team. You will work with TypeScript, React and Node.js " +
      "on the products that our customers use every day. Requirements: experience with APIs, knowledge of " +
      "PostgreSQL and a will to learn. We offer remote work, flexible hours and a team that supports your growth.";
    assert.deepEqual(languageFlags(english), []);
    assert.deepEqual(languageFlags(`${english} Spanish is a plus.`), []);
    assert.deepEqual(languageFlags("Hola, equipo."), [], "too short to judge");
  });
});

describe("fix: year ranges are read by their lower number", () => {
  test("'3-30 years' and '3 to 5 years' ask for 3 and are dropped", () => {
    assert.equal(drop("Developer", "3-30 years of experience"), "asks for 3+ years");
    assert.equal(drop("Developer", "3 to 5 years of experience"), "asks for 3+ years");
    assert.equal(drop("Developer", "3–30 years of experience"), "asks for 3+ years");
  });
  test("'2-4 years' is kept as a stretch, '1-3 years' is kept with no flag", () => {
    assert.equal(drop("Developer", "2-4 years of experience"), null);
    assert.equal(flag("Developer", "2-4 years of experience"), "stretch: asks 2 years");
    assert.equal(drop("Developer", "1-3 years of experience"), null);
    assert.equal(flag("Developer", "1-3 years of experience"), null);
  });
  test("other dashes join a range too: em dash, non-breaking hyphen, minus, mis-decoded en dash", () => {
    for (const dash of ["—", "‑", "−", "~", "â\u0080\u0093"]) {
      assert.equal(drop("Developer", `1${dash}3 years of experience`), null, JSON.stringify(dash));
      assert.equal(drop("Developer", `2${dash}4 years of experience`), null, JSON.stringify(dash));
      assert.equal(drop("Developer", `3${dash}30 years of experience`), "asks for 3+ years", JSON.stringify(dash));
    }
  });
});

describe("fix: 'where we have an office' is not open to Kosovo", () => {
  const verdict = (locationText: string) =>
    classifyEligibility({ title: "Developer", locationText, description: "", workplace: "remote" });
  test("EMEA / countries where the company has an office or entity -> Check", () => {
    for (const loc of [
      "EMEA, where we have an office",
      "Remote - EMEA (countries where we have entities)",
      "Europe, in countries where we have offices",
      "Countries where we have entities",
      "Worldwide (where the company has a legal entity)",
    ]) {
      const e = verdict(loc);
      assert.equal(e.verdict, "Check", loc);
      assert.equal(e.reason, "only where they have an office/entity", loc);
    }
  });
  test("plain EMEA is still Eligible, and US-only with an office is still Not eligible", () => {
    assert.equal(verdict("EMEA").verdict, "Eligible");
    assert.equal(verdict("US, where we have an office").verdict, "Not eligible");
  });
});
