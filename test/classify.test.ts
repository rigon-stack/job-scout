// Every location, title and phrase below was copied from a real response in
// samples/ (npm run samples; not in git). The file is named in each comment.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { classifyEligibility, classifyEmployment, classifyLevel, classifyRole, levelDropReason, matchStack, notAnOpeningReason, notAnOpeningTitleFlag } from "../src/classify.ts";
import { ROLE_EXCLUDE, ROLE_INCLUDE } from "../src/rules.ts";
import type { Workplace } from "../src/types.ts";

function eligibility(locationText: string, opts: { workplace?: Workplace; title?: string; description?: string } = {}) {
  return classifyEligibility({
    locationText,
    title: opts.title ?? "Full Stack Developer",
    description: opts.description ?? "",
    workplace: opts.workplace ?? "remote",
  });
}

describe("classifyEligibility", () => {
  test("worldwide is Eligible (remotive.json)", () => {
    const e = eligibility("Worldwide");
    assert.equal(e.verdict, "Eligible");
    assert.equal(e.workSetup, "Remote (worldwide)");
  });

  test("Europe is Eligible as EMEA (remotive.json, ashby.json)", () => {
    const e = eligibility("Europe");
    assert.equal(e.verdict, "Eligible");
    assert.equal(e.workSetup, "Remote (EMEA)");
  });

  test("a mixed list that includes Europe is Eligible (remotive.json)", () => {
    assert.equal(eligibility("Northern America, LATAM, Europe, APAC").verdict, "Eligible");
    assert.equal(eligibility("Americas, Europe, Israel").verdict, "Eligible");
    assert.equal(
      eligibility("Europe, USA, UK, Canada, Australia, Ireland, Switzerland, Singapore, Mexico, Iceland, Norway").verdict,
      "Eligible",
    );
  });

  test("Ashby 'Remote, Global' is Eligible (live Supabase board)", () => {
    assert.equal(eligibility("Remote, Global").verdict, "Eligible");
  });

  test("US-only locations are Not eligible (remotive.json)", () => {
    for (const loc of ["USA", "USA, Canada, USA timezones", "USA, Canada, Argentina, Mexico, Peru"]) {
      const e = eligibility(loc);
      assert.equal(e.verdict, "Not eligible", loc);
      assert.match(e.reason, /restricted to/);
    }
  });

  test("a country list without Kosovo or Europe is Not eligible (remotive.json)", () => {
    assert.equal(eligibility("France, Japan, Turkey, Vietnam, Mexico, Norway").verdict, "Not eligible");
  });

  test("'North America' and 'Remote - United States' are Not eligible (ashby.json, greenhouse.json)", () => {
    assert.equal(eligibility("North America").verdict, "Not eligible");
    assert.equal(eligibility("Remote - United States").verdict, "Not eligible");
    assert.equal(eligibility("Remote - United States").workSetup, "Remote (US only)");
  });

  test("hybrid is Not eligible, from the location text or the API field (greenhouse.json, lever.json)", () => {
    assert.equal(eligibility("Hybrid - London, Berlin", { workplace: "unknown" }).reason, "hybrid");
    assert.equal(eligibility("London, Stockholm", { workplace: "hybrid" }).reason, "hybrid");
  });

  test("Arbeitnow remote:false is Not eligible as on-site (arbeitnow.json)", () => {
    const e = eligibility("Berlin", { workplace: "onsite" });
    assert.equal(e.verdict, "Not eligible");
    assert.equal(e.workSetup, "On-site");
  });

  test("a region in the title beats an open location (live Supabase board)", () => {
    const e = eligibility("Remote, Global", { title: "Platform Security Engineer (AMER/APAC)" });
    assert.equal(e.verdict, "Not eligible");
    assert.match(e.reason, /title says/);
  });

  test("a title naming EMEA does not block an open location (himalayas.json)", () => {
    assert.equal(eligibility("Worldwide", { title: "AI Sales Engineer, (EMEA)" }).verdict, "Eligible");
  });

  test("'Remote, AMER' is Not eligible (live Supabase board)", () => {
    assert.equal(eligibility("Remote, AMER").verdict, "Not eligible");
  });

  test("empty or bare 'Remote' location is Check, never Eligible (remoteok.json, arbeitnow.json)", () => {
    for (const loc of ["", "Remote", "Remote job"]) {
      const e = eligibility(loc);
      assert.equal(e.verdict, "Check", JSON.stringify(loc));
      assert.equal(e.reason, "region not stated");
      assert.equal(e.workSetup, "");
    }
  });

  test("a single city on a remote job is Check (arbeitnow.json)", () => {
    const e = eligibility("Braunschweig");
    assert.equal(e.verdict, "Check");
    assert.equal(e.reason, "unrecognised location");
  });

  test("EU-only is Check because Kosovo is not in the EU (ashby.json address)", () => {
    assert.equal(eligibility("European Union").verdict, "Check");
  });

  test("description red flags downgrade Eligible to Check (remoteok.json)", () => {
    const cases = [
      "Candidates must be authorized to work in the United States without current or future employer sponsorship.",
      "We are not considering candidates that need any type of US work authorization now or in the future.",
      "Valid EU passport (mandatory).",
    ];
    for (const description of cases) {
      const e = eligibility("Worldwide", { description });
      assert.equal(e.verdict, "Check", description);
      assert.match(e.reason, /^description says/);
    }
  });

  test("a description listing Europe is not a red flag (remotive.json)", () => {
    const description = "You must be located in the Americas, Europe, or Israel to apply.";
    assert.equal(eligibility("Americas, Europe, Israel", { description }).verdict, "Eligible");
  });

  test("the description can never upgrade to Eligible", () => {
    assert.equal(eligibility("", { description: "Work from anywhere in the world!" }).verdict, "Check");
  });
});

function level(title: string, description = "", sourceSeniority: string[] = []) {
  return classifyLevel({ title, description, sourceSeniority });
}

describe("classifyLevel", () => {
  test("senior words in the title (remotive.json, himalayas.json)", () => {
    for (const title of ["Senior / Staff Fullstack Engineer", "Principal Product Designer", "QA Automation Lead"]) {
      assert.equal(level(title).level, "Senior", title);
      assert.equal(level(title).reason, "title");
    }
  });

  test("'Mid to Senior' counts as Senior, the higher bar (himalayas.json)", () => {
    assert.equal(level("Backend / Full Stack Developer (Mid to Senior)").level, "Senior");
  });

  test("junior title (himalayas live run)", () => {
    assert.equal(level("Junior Full-Stack Developer").level, "Junior");
  });

  test("title wins over years and source seniority", () => {
    assert.equal(level("Junior Full-Stack Developer", "5+ years of experience", ["Senior"]).level, "Junior");
  });

  test("years of experience from the description (himalayas.json, remotive.json)", () => {
    assert.equal(level("Full Stack Developer", "3+ years of commercial experience with React").level, "Mid");
    assert.equal(level("Developer", "2-5 years of experience building customer-facing products").level, "Mid");
    assert.equal(level("Developer", "Requirements: 5+ years of professional experience").level, "Senior");
    assert.equal(level("Developer", "1+ year of experience with TypeScript").level, "Junior");
  });

  test("the highest years requirement wins", () => {
    const d = "2+ years of experience with Kubernetes. 4+ years of experience with Node.js.";
    const l = level("Backend Developer", d);
    assert.equal(l.level, "Senior");
    assert.match(l.detail, /^4\+ years/);
  });

  test("the Level column reads years like the filter: only required years count", () => {
    assert.equal(level("Developer", "1+ years of experience with React. 5+ years of experience preferred").level, "Junior");
    assert.equal(level("Developer", "3+ years TypeScript").level, "Mid", "N+ years without 'experience'");
    assert.equal(level("Developer", "5+ years of software engineering experience, with Golang strongly preferred.").level, "Senior");
    const l = level("Developer", "1+ years preferred");
    assert.equal(l.level, "Junior");
    assert.equal(l.reason, "preferred years");
    assert.equal(level("Developer", "3+ years preferred").level, "Not stated");
  });

  test("company boasts of 10+ years are ignored (himalayas.json)", () => {
    const d = "With over 20 years of experience in design, development, and quality assurance, Teravision Technologies offers custom solutions for a wide range of industries in the USA, Europe, and Latin America.";
    assert.equal(level("Web Developer", d).level, "Not stated");
  });

  test("the Level column shows decimals and months as years, never '5 years' from '1.5 years'", () => {
    const l = level("Developer", "1.5 years of experience with React");
    assert.equal(l.level, "Junior");
    assert.equal(l.detail, "1.5 years of experience");
    assert.equal(level("Developer", "18 months of experience with React").level, "Junior");
    assert.equal(level("Developer", "24 months of experience with React").level, "Mid");
    assert.equal(level("Developer", "4.5 years of experience").level, "Senior");
  });

  test("falls back to Himalayas seniority (himalayas.json)", () => {
    assert.equal(level("WordPress & Next.js Developer", "", ["Mid-level"]).level, "Mid");
    assert.equal(level("Web Developer", "", ["Senior"]).level, "Senior");
  });

  test("no signal is Not stated", () => {
    assert.equal(level("Product Engineer").level, "Not stated");
  });
});

describe("matchStack", () => {
  test("finds core and bonus keywords", () => {
    const m = matchStack({ title: "Full Stack Developer", tags: ["next.js"], description: "TypeScript/Node.js, PostgreSQL and LLMs" });
    assert.deepEqual(m.core, ["TypeScript", "Next.js", "Node", "PostgreSQL"]);
    assert.deepEqual(m.bonus, ["AI/LLM"]);
  });

  test("'multi-node' GPU training is not Node.js (himalayas live run)", () => {
    const m = matchStack({ title: "ML Engineer", tags: [], description: "large-scale distributed training (multi-node, multi-GPU)" });
    assert.deepEqual(m.core, []);
  });

  test("'TS/Node' counts as Node (himalayas live run)", () => {
    assert.ok(matchStack({ title: "", tags: [], description: "Proven backend experience in TS/Node" }).core.includes("Node"));
  });
});

describe("classifyEmployment", () => {
  test("raw values from each source", () => {
    assert.equal(classifyEmployment({ employmentType: "full_time", title: "" }), "Full-time"); // remotive
    assert.equal(classifyEmployment({ employmentType: "FullTime", title: "" }), "Full-time"); // ashby
    assert.equal(classifyEmployment({ employmentType: "Contractor", title: "" }), "Contract"); // himalayas
    assert.equal(classifyEmployment({ employmentType: "Full Time Contractor", title: "" }), "Contract"); // lever
    assert.equal(classifyEmployment({ employmentType: "Internship", title: "" }), "Internship"); // lever
    assert.equal(classifyEmployment({ employmentType: "part_time", title: "" }), "Part-time"); // remotive
    assert.equal(classifyEmployment({ employmentType: "", title: "Software Engineer" }), "Not stated");
  });
});

// Failing inputs reported by the code review. Each one used to be wrong.
describe("review regressions", () => {
  test("'worldwide' words next to a restricted place are Check, not Eligible", () => {
    for (const loc of ["Anywhere in the United States", "Global (US-based)", "International - US citizens only", "Worldwide (US timezones)"]) {
      assert.equal(eligibility(loc).verdict, "Check", loc);
    }
  });

  test("EU in the location beats Europe", () => {
    for (const loc of ["Remote - Anywhere in the EU", "Europe (EU work permit required)", "Remote, EU / Europe", "Western Europe"]) {
      assert.equal(eligibility(loc).verdict, "Check", loc);
    }
  });

  test("'U.S.' followed by a space is a red flag", () => {
    for (const description of [
      "Candidates must be located in the U.S. to apply.",
      "You must be authorized to work in the U.S. without sponsorship.",
    ]) {
      assert.equal(eligibility("Worldwide", { description }).verdict, "Check", description);
    }
  });

  test("wider red-flag phrasing", () => {
    for (const description of [
      "Applicants must currently reside in the United States.",
      "You must be located within the United States.",
      "Must be a US citizen.",
      "Candidates must be located in North America.",
      "Open to candidates in the US and Canada only.",
      "You must be based in Germany.",
      "This role requires you to be based in Poland.",
    ]) {
      assert.equal(eligibility("Europe", { description }).verdict, "Check", description);
    }
  });

  test("lowercase 'us' is not the United States", () => {
    assert.equal(eligibility("Worldwide", { description: "Join us only if you love TypeScript" }).verdict, "Eligible");
  });

  test("'on site' with a space, and Greenhouse locations that don't say remote", () => {
    assert.equal(eligibility("Europe (on site)", { workplace: "unknown" }).verdict, "Not eligible");
    assert.equal(eligibility("Berlin - Office, Europe", { workplace: "unknown" }).verdict, "Check");
    assert.equal(eligibility("Remote - Europe", { workplace: "unknown" }).verdict, "Eligible");
  });

  test("Latin America is labelled LatAm, not US", () => {
    const e = eligibility("Latin America");
    assert.equal(e.reason, "restricted to LatAm");
    assert.equal(e.workSetup, "");
  });

  test("Lever remote 'New York, NY (US)' is Not eligible via the country code", () => {
    assert.equal(eligibility("New York, NY (US)").verdict, "Not eligible");
  });

  test("a 10-year company boast does not make a job Senior", () => {
    assert.equal(level("Developer", "Founded in 2014, we bring 10 years of experience in fintech.").level, "Not stated");
  });

  test("real Arbeitnow job_types (arbeitnow.json)", () => {
    const kind = (employmentType: string) => classifyEmployment({ employmentType, title: "" });
    assert.equal(kind("Part-time permanent"), "Part-time");
    assert.equal(kind("parttime permanent"), "Part-time");
    assert.equal(kind("parttime fixed term"), "Part-time");
    assert.equal(kind("Full or part time"), "Full-time");
    assert.equal(kind("Traineeship"), "Internship");
    assert.equal(kind("Nebentätigkeit"), "Part-time");
    assert.equal(kind("fulltime fixed term"), "Contract");
  });
});

describe("follow-up regressions", () => {
  test("'Leader' in the title is Senior (live Supabase board)", () => {
    assert.equal(level("Technical Account Management (TAM) Leader").level, "Senior");
  });
});

describe("round 3: filter quality", () => {
  // Same logic as the Role step in src/pipeline.ts.
  const inLane = (title: string) =>
    !ROLE_EXCLUDE.some((r) => r.pattern.test(title)) && ROLE_INCLUDE.some((r) => r.pattern.test(title));

  test("titles in my lane are kept (from the first 13 results)", () => {
    for (const title of [
      "WordPress & Next.js Developer",
      "Full Stack Developer",
      "Backend Developer",
      "Backend Engineer",
      "Junior Full-Stack Developer",
      "Software Engineer, Platform",
      "Product Engineer",
      "AI agent engineer",
      "Frontend Engineer",
      "AI Automation Engineer",
    ]) {
      assert.ok(inLane(title), title);
    }
  });

  test("titles outside my lane are dropped (from the first 13 results)", () => {
    for (const title of [
      "DevSecOps Engineer",
      "Cyber Security Engineer | Remote - Contract",
      "FinOps Engineer",
      "Design Engineer (Web & Brand)",
      "Database Support Engineer (EMEA)",
      "Senior Data Scientist",
      "QA Automation Engineer",
      "Backend Security Engineer", // exclude wins over include
      "Release Engineer", // matches neither list
    ]) {
      assert.ok(!inLane(title), title);
    }
  });

  test("'Experienced' in the title is Senior (Bright Data, himalayas live run)", () => {
    const l = level("Experienced Backend JavaScript Developer - Worldwide");
    assert.equal(l.level, "Senior");
    assert.equal(l.detail, "Experienced");
  });

  test("4+ years in the description is Senior, and the reason quotes it", () => {
    const l = level("Backend Developer", "You have 4+ years of professional experience with Node.js.");
    assert.equal(l.level, "Senior");
    assert.equal(l.reason, "years of experience");
    assert.match(l.detail, /^4\+ years/);
  });

  test("Himalayas 'Worldwide' is downgraded by restrictions in the description", () => {
    for (const description of [
      "Candidates must be based in Spain.",
      "You must reside in Texas or Florida.",
      "This position is US only.",
      "EST hours required.",
      "You must overlap with US Eastern time for at least 4 hours.",
      "US time zones only, please.",
    ]) {
      const e = eligibility("Worldwide", { description });
      assert.equal(e.verdict, "Check", description);
    }
  });

  test("a description restriction that includes Europe is not a red flag", () => {
    assert.equal(eligibility("Worldwide", { description: "You must be based in Europe or the UK." }).verdict, "Eligible");
    assert.equal(eligibility("Worldwide", { description: "Our team is spread across PT and CET." }).verdict, "Eligible");
  });
});

describe("round 4: stack-match fallback", () => {
  const role = (title: string, description = "") => classifyRole({ title, description });

  test("an Engineer/Developer title with 2+ core keywords in the description is Check", () => {
    const r = role("Supalite Engineer", "You'll build with TypeScript on top of PostgreSQL.");
    assert.equal(r.decision, "check");
    assert.equal(r.reason, "stack in description: TypeScript, PostgreSQL");
  });

  test("only one core keyword is not enough (Supabase Release Engineer)", () => {
    assert.equal(role("Release Engineer", "Ship PostgreSQL releases.").decision, "drop");
  });

  test("the exclude list still wins over the stack", () => {
    assert.equal(role("Security Engineer", "TypeScript, React, Node.js").decision, "drop");
  });

  test("a title without Engineer/Developer gets no second chance", () => {
    assert.equal(role("Solutions Consultant", "TypeScript, React, Node.js").decision, "drop");
  });

  test("developer relations is in my lane", () => {
    assert.equal(role("Developer Relations Engineer").decision, "keep");
  });
});

describe("round 5: platform engineer", () => {
  test("'Platform Engineer' is excluded even with a stack match (Supabase)", () => {
    const r = classifyRole({ title: "Platform Engineer - Compute Capacity", description: "TypeScript and PostgreSQL" });
    assert.equal(r.decision, "drop");
    assert.equal(r.reason, "excluded: platform engineer");
  });

  test("'Software Engineer, Platform' is still in my lane (Speechify)", () => {
    assert.equal(classifyRole({ title: "Software Engineer, Platform", description: "" }).decision, "keep");
  });
});

// How the years are READ (ranges, months, preferred, company years). These run
// with a threshold of 2 passed in, so "2 years" cases keep testing the edges;
// the config default (3) is tested in the next describe.
describe("level filter: reading the years (threshold 2 passed in)", () => {
  const drop = (title: string, description = "", sourceSeniority: string[] = []) =>
    levelDropReason({ title, description, sourceSeniority }, 2);

  test("junior titles are kept", () => {
    for (const t of ["Junior Backend Engineer (Europe)", "Jr. Developer", "Entry-level Software Engineer", "Graduate Developer", "New Grad Software Engineer", "Associate Software Engineer"]) {
      assert.equal(drop(t), null, t);
    }
  });
  test("about 1 year or less in the description is kept (a range's lower bound counts)", () => {
    assert.equal(drop("Backend Engineer", "approximately 1 year of professional software engineering experience"), null);
    assert.equal(drop("Developer", "0-2 years of experience"), null);
    assert.equal(drop("Developer", "1+ years of experience with TypeScript"), null);
  });
  test("drop titles win over keep titles", () => {
    assert.equal(drop("Senior Associate Engineer"), "title says Senior");
    for (const t of ["Sr Engineer", "Team Lead", "Staff Engineer", "Principal Engineer", "Head of Engineering", "Engineering Manager"]) {
      assert.notEqual(drop(t), null, t);
    }
  });
  test("2+ years is dropped, even with a junior title", () => {
    assert.equal(drop("Junior Developer", "2+ years of experience"), "asks for 2+ years");
    assert.equal(drop("Junior Developer", "3+ years of experience"), "asks for 2+ years");
    assert.equal(drop("Developer", "5+ yrs experience; 1 year of experience with Go"), "asks for 2+ years");
    assert.equal(drop("Developer", "2-4 years of experience"), "asks for 2+ years");
  });
  test("no level and no years is kept (flagged, see levelFlag)", () => {
    assert.equal(drop("Product Engineer", "TypeScript and React"), null);
  });
  test("only required years count; preferred years are ignored", () => {
    assert.equal(drop("Software Engineer", "1+ years TypeScript; 3+ years Node preferred"), null);
    assert.equal(drop("Software Engineer", "2+ years nice to have"), null);
    assert.equal(drop("Software Engineer", "2+ years required"), "asks for 2+ years");
  });
  test("only preferred years above 1 are kept (never a drop)", () => {
    assert.equal(drop("Software Engineer", "3+ years preferred"), null);
    assert.equal(drop("Junior Developer", "2+ years nice to have"), null);
    assert.equal(drop("Frontend Engineer", "Ideally 3+ years of experience with React", ["Entry-level"]), null);
  });
  test("no required years and a preferred count of 1 or less keeps it, like a Junior label", () => {
    assert.equal(drop("Software Engineer", "1+ years preferred"), null);
    assert.equal(drop("Software Developer", "Preferred Qualifications\n1+ years of hands-on experience in TypeScript\n3+ years with Go"), null, "lowest preferred count");
    assert.equal(drop("Software Engineer", "1+ years preferred", ["Mid-level"]), null);
  });
  test("plain 'N years' and number words count as required years", () => {
    for (const d of ["Minimum 2 years of professional software development", "2 years working with React and Node", "At least two years of experience"]) {
      assert.equal(drop("Junior Developer", d), "asks for 2+ years", d);
    }
  });
  test("a cap is not a minimum, and a range is never read from its second number", () => {
    const d = "This is an entry or junior-level position for new graduates and/or those candidates with less than five (5) years of experience in an applicable industry.";
    assert.equal(drop("Surveyor I", d), null);
    assert.equal(drop("Junior Developer", "up to 3 years of experience"), null);
    assert.equal(drop("Junior Developer", "Promotion review within 1-3 years"), null);
    assert.equal(drop("Junior Developer", "a degree in engineering (minimum two (2) years program)"), null, "a study length is not experience");
    assert.equal(drop("Developer", "ideally with at least one or two years of your studies remaining"), null);
  });
  test("time phrases are not years asked", () => {
    for (const d of ["Founded 5 years ago", "We grew 3x over the past 3 years", "Our product is 4 years old", "Promotion review within 2 years", "A 3-year contract", "Part of the team for a commitment of at least 1 year", "A contract of 2 years"]) {
      assert.equal(drop("Junior Developer", d), null, d);
    }
  });
  test("a bullet line starting with a preferred word is not a heading", () => {
    assert.equal(drop("Junior Developer", "Requirements:\n- Ideally a CS degree\n- 3+ years of experience with React"), "asks for 2+ years");
    for (const bullet of ["- Bonus points for open source work", "* Preferred: AWS", "• Nice to have a portfolio"]) {
      assert.equal(drop("Junior Developer", `Requirements:\n${bullet}\n- 2+ years of experience with React`), "asks for 2+ years", bullet);
    }
    assert.equal(drop("Junior Developer", "Requirements:\n- 1+ years of TypeScript\n- Nice to have:\n- 3+ years of experience with Go"), null, "a bullet ending with ':' is a heading");
  });
  test("other ways of writing required years", () => {
    for (const d of ["Minimum of three (3) years of experience with React", "3 (three) years of experience", "3-plus years of experience building web apps", "2 or more years of experience with Node.js"]) {
      assert.equal(drop("Junior Developer", d), "asks for 2+ years", d);
    }
    assert.equal(level("Developer", "Minimum of three (3) years of experience").detail, "three (3) years of experience");
    assert.equal(drop("Developer", "one (1) year of experience"), null);
  });
  test("a preferred word in a bracket right after the years makes them preferred", () => {
    assert.equal(drop("Software Engineer", "2+ years experience (preferred)"), null);
    assert.equal(drop("Software Engineer", "1+ years TypeScript. 3+ years Node.js (preferred)"), null);
    assert.equal(drop("Software Engineer", "3+ years of experience (Python preferred), with Go"), "asks for 2+ years", "the word is about a detail in the bracket");
    assert.equal(drop("Software Engineer", "3+ years of experience, (preferred) in fintech"), "asks for 2+ years", "comma rule");
  });
  test("decimals and months: under 2 years keeps, 2 or more drops", () => {
    assert.equal(drop("Developer", "1.5 years of experience with React"), null);
    assert.equal(drop("Developer", "18 months of experience with React"), null);
    assert.equal(drop("Developer", "6-12 months of experience"), null);
    assert.equal(drop("Developer", "24 months of experience with React"), "asks for 2+ years");
    assert.equal(drop("Developer", "2.5 years of experience"), "asks for 2+ years");
    assert.equal(drop("Junior Developer", "6 months of paid parental leave"), null, "leave is not years asked");
    assert.equal(drop("Junior Developer", "A probation period of 6 months"), null);
    assert.equal(drop("Developer", "Have 12+ months in a closing role"), null, "months about experience count");
    assert.equal(drop("Developer", "Have 24+ months in a closing role"), "asks for 2+ years");
    // Real Arbeitnow/Himalayas text: months that are not experience.
    for (const d of ["You may move to a software engineering role after 6-12 months.", "Your Applicant Data will be retained for up to six (6) months after completion of the recruitment process.", "Talent & People Partner (24 month FTC)", "Internship, Planned duration: 24 months", "Our projects are typically 24-30 months delivered remotely."]) {
      assert.equal(drop("Junior Developer", d), null, d);
    }
  });
  test("10+ years counts when it's about the candidate", () => {
    for (const d of ["10+ years of experience", "You have 12+ years of software engineering experience", "10 years of industry experience required", "15+ years in partnerships"]) {
      assert.equal(drop("Developer", d), "asks for 2+ years", d);
    }
    assert.equal(level("Developer", "10+ years of experience").level, "Senior");
  });
  test("years about the company never count", () => {
    for (const d of [
      "Acme has been around for 10+ years in business.",
      "For over 10 years we have built tools for developers.",
      "We have over 15 years of experience in fintech.",
      "We've been in business for more than 12 years.",
      "Founded in 2014, we bring 10 years of experience in fintech.",
      "With over 20 years of experience in design, development, and quality assurance, Teravision Technologies offers custom solutions.",
    ]) {
      assert.equal(drop("Junior Developer", d), null, d);
    }
    assert.equal(drop("Developer", "With over 10 years of experience, you will lead the team."), "asks for 2+ years", "'you' makes it about the candidate");
    assert.equal(drop("Junior Developer", "We have 20 years in business. You have 3+ years of experience with React."), "asks for 2+ years");
  });
  test("preferred years never drop a posting", () => {
    assert.equal(drop("Software Engineer", "1+ years of experience with React. 5+ years of experience preferred"), null);
  });
  test("years under a preferred heading are ignored, under a required heading they count", () => {
    const d = "Requirements:\n- 1+ years of experience with TypeScript\nPreferred Qualifications\n- 3+ years of experience with Node.js";
    assert.equal(drop("Software Engineer", d), null);
    assert.equal(drop("Software Engineer", "Nice to have:\n- Go\nWhat we're looking for\n- 2+ years of experience with React"), "asks for 2+ years");
  });
  test("a preferred word after a comma is about a detail, so the years still count", () => {
    assert.equal(drop("Software Engineer", "5+ years of software engineering experience, with Golang strongly preferred."), "asks for 2+ years");
    assert.equal(drop("Software Engineer", "2+ years of experience in a fraud role, preferably within e-commerce"), "asks for 2+ years");
  });
  test("several required counts: the highest counts; in a range the lower number counts", () => {
    assert.equal(drop("Software Engineer", "1-3 years of experience with React"), null);
    assert.equal(drop("Software Engineer", "1+ years of TypeScript experience. 2-4 years of experience with Node.js"), "asks for 2+ years");
  });
  test("a Mid-level or Intermediate title alone is not a drop; the years decide", () => {
    assert.equal(drop("Mid-level Developer", "1+ years of experience"), null);
    assert.equal(drop("Mid-level Developer", "2+ years of experience"), "asks for 2+ years");
    assert.equal(drop("Mid-level Developer"), null);
    assert.equal(drop("Intermediate Developer", "1+ years of experience"), null);
    assert.equal(drop("Intermediate Developer", "2+ years of experience"), "asks for 2+ years");
    assert.equal(drop("Intermediate Developer"), null);
  });
  test("a Mid-level source label alone is not a drop; the years decide", () => {
    assert.equal(drop("Full Stack Developer", "1+ years of hands-on experience", ["Mid-level"]), null);
    assert.equal(drop("Full Stack Developer", "2+ years of hands-on experience", ["Mid-level"]), "asks for 2+ years");
    assert.equal(drop("Full Stack Developer", "", ["Mid-level"]), null);
  });
  test("a Senior source label alone is not a drop (kept as Check, see sourceLabelFlag)", () => {
    assert.equal(drop("Junior Developer", "", ["Senior"]), null);
    assert.equal(drop("Developer", "3+ years of experience", ["Senior"]), "asks for 2+ years");
  });
  test("an Entry-level or Junior source label is a keep signal", () => {
    assert.equal(drop("Frontend Engineer", "", ["Entry-level"]), null);
    assert.equal(drop("Frontend Engineer", "", ["Junior"]), null);
  });
  test("drop rules still win over an Entry-level label", () => {
    assert.equal(drop("Senior Engineer", "", ["Entry-level"]), "title says Senior");
    assert.equal(drop("Developer", "3+ years of experience", ["Entry-level"]), "asks for 2+ years");
  });
  test("'internal' is not 'intern'", () => {
    assert.equal(drop("Junior Internal Tools Engineer"), null);
  });
});

describe("notAnOpeningReason", () => {
  const reason = (title: string, description = "") => notAnOpeningReason({ title, description });

  test("talent pools and future positions in the title are NOT dropped (title alone): kept as Check", () => {
    assert.equal(reason("Backend, Frontend, and Fullstack Engineering Expression of Interest Form"), null);
    assert.equal(reason("Junior Frontend Developer - Future Position"), null);
    assert.equal(reason("Join our Talent Pool"), null);
    assert.equal(reason("Engineering Talent Community"), null);
    const flag = (t: string) => notAnOpeningTitleFlag(t)?.reason;
    assert.equal(flag("Backend, Frontend, and Fullstack Engineering Expression of Interest Form"), "possibly not a current opening, read in full");
    assert.equal(flag("Junior Frontend Developer - Future Position"), "possibly not a current opening, read in full");
    assert.equal(flag("Join our Talent Pool"), "talent pool, read in full");
    assert.equal(flag("Engineering Talent Community"), "talent pool, read in full");
    assert.equal(flag("Software Engineer - General Application"), "general application, read in full");
    assert.equal(flag("Junior Full Stack Developer"), undefined);
  });
  test("future/potential position and expression of interest in the description are dropped", () => {
    assert.equal(reason("Junior Frontend Developer", "This is a potential position. Planned for hiring in Q4 - 2024."), 'says "potential position"');
  });
  test("talent pool/community in the description alone does not drop", () => {
    assert.equal(reason("Junior Full Stack Developer", "Not the right fit? Join our Talent Community."), null);
    assert.equal(reason("Backend Engineer", "audio of outstanding quality from our voice talent pool"), null);
  });
  test("a normal posting is kept", () => {
    assert.equal(reason("Junior Full Stack Developer", "TypeScript, React and PostgreSQL"), null);
  });
});

describe("internships (kept unless student-only or unpaid)", () => {
  const drop = (title: string, description = "", sourceSeniority: string[] = []) =>
    levelDropReason({ title, description, sourceSeniority });

  test("'currently enrolled' and other student-only wording is dropped", () => {
    assert.equal(drop("Software Engineering Intern", "You are currently enrolled in a Bachelor's degree in Computer Science."), "internship for current students");
    for (const d of ["Currently pursuing a degree in CS", "Must be enrolled at a university", "Open to current students only", "Returning to school after the internship", "Students in their penultimate year", "Graduating in 2027", "Expected graduation: May 2028"]) {
      assert.equal(drop("Software Engineer Intern", d), "internship for current students", d);
    }
  });
  test("a graduation year before 2027 is not student-only", () => {
    assert.equal(drop("Software Engineer Intern", "Graduated in 2025 or earlier, paid stipend"), null);
  });
  test("'unpaid' and other no-pay wording is dropped", () => {
    assert.equal(drop("Frontend Developer Internship", "This is an unpaid internship for recent graduates."), "internship is unpaid");
    for (const d of ["No compensation is offered", "For credit only", "A volunteer position", "Compensation: N/A",
      "There is no stipend", "No salary is offered", "Stipend: not provided", "Salary: not offered"]) {
      assert.equal(drop("Web Developer Intern", d), "internship is unpaid", d);
    }
  });
  test("'Salary: not stated' is unknown pay, not unpaid", () => {
    assert.equal(drop("Web Developer Intern", "Salary: not stated"), null);
  });
  test("pay that starts later is not unpaid", () => {
    for (const d of ["No pay for the first month", "No stipend during the first 3 months", "No salary until month two",
      "Stipend: None initially", "Stipend: none for the first month"]) {
      assert.equal(drop("Web Developer Intern", d), null, d);
    }
  });
  test("pay that starts later is labelled 'Internship, pay not stated'", () => {
    for (const d of ["Stipend: None initially", "No pay for the first month"]) {
      assert.equal(level("Web Developer Intern", d).level, "Internship, pay not stated", d);
    }
  });
  test("known gap: pay later plus an amount is still 'Internship, pay not stated'", () => {
    // Left as is on purpose; the amount after "then" is not read.
    assert.equal(level("Web Developer Intern", "No pay for the first month, then EUR 1,000/month").level, "Internship, pay not stated");
  });
  test("a graduate-friendly paid internship is kept with Level 'Internship'", () => {
    const d = "Open to recent graduates. Paid internship, EUR 1,200 per month. TypeScript and React.";
    assert.equal(drop("Software Engineer Intern", d), null);
    assert.equal(level("Software Engineer Intern", d).level, "Internship");
    assert.equal(classifyLevel({ title: "Software Engineer Intern", description: "", sourceSeniority: [], salary: "$2,000/month" }).level, "Internship");
  });
  test("an internship with no pay info is kept as 'Internship, pay not stated'", () => {
    const d = "Open to recent graduates. Build features with TypeScript and React.";
    assert.equal(drop("Software Engineer Intern", d), null);
    assert.equal(level("Software Engineer Intern", d).level, "Internship, pay not stated");
  });
  test("an 'Intern' source label counts as an internship", () => {
    assert.equal(drop("Software Engineer", "Currently enrolled students only", ["Intern"]), "internship for current students");
    assert.equal(level("Software Engineer", "", ["Intern"]).level, "Internship, pay not stated");
  });
  test("the other drop titles still win", () => {
    assert.equal(drop("Senior Engineering Intern"), "title says Senior");
  });
});
