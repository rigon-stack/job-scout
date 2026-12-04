export type SourceName =
  | "Remotive"
  | "Remote OK"
  | "Himalayas"
  | "Arbeitnow"
  | "Greenhouse"
  | "Lever"
  | "Ashby"
  | "Jobicy"
  | "Working Nomads";

// What the API itself says about remote/office, when it says anything.
export type Workplace = "remote" | "hybrid" | "onsite" | "unknown";

// One job posting, normalised from any source.
export type Job = {
  source: SourceName;
  company: string;
  title: string;
  url: string;
  postedAt: Date | null; // null when the source gives no date
  locationText: string; // raw text from the API, e.g. "Remote (EMEA)" or ""
  description: string; // plain text, HTML stripped
  salary: string | null;
  employmentType: string; // raw, e.g. "full_time", "FullTime", "Permanent"
  workplace: Workplace;
  tags: string[];
  sourceSeniority: string[]; // Himalayas gives e.g. ["Mid-level"]; others []
};

// The values below match the dropdowns in the Google Sheet tracker.
export type WorkSetup =
  | "Remote (worldwide)"
  | "Remote (EMEA)"
  | "Remote (US only)"
  | "Hybrid"
  | "On-site"
  | ""; // unknown: left blank rather than guessed

export type Verdict = "Eligible" | "Check" | "Not eligible";
export type Level = "Junior" | "Mid" | "Senior" | "Not stated" | "Internship" | "Internship, pay not stated";
export type EmploymentKind = "Full-time" | "Contract" | "Part-time" | "Internship" | "Not stated";

// Every classifier returns a short `reason` (used for counting in the
// summary) and a `detail` with the evidence it found (used in Notes).
export type Eligibility = { verdict: Verdict; reason: string; detail: string; workSetup: WorkSetup };
export type LevelResult = { level: Level; reason: string; detail: string };
// A reason to look at a kept posting before applying, with the evidence.
export type Flag = { reason: string; detail: string };
export type StackMatch = { core: string[]; bonus: string[] };
// "keep": title is in my lane. "check": not in my lane list, but the stack
// matches, so keep it as Check. "drop": excluded or not in my lane.
// `note`: a Check flag the Role step adds itself (general application, title
// outside my usual lane); the posting is never Eligible.
export type RoleResult = { decision: "keep" | "check" | "drop"; reason: string; note?: Flag };
// Why a filter step removed a posting: `reason` is counted in the summary,
// `detail` is the exact evidence ("title: Senior", "required years: 5").
export type Drop = { reason: string; detail: string };

// Still-open check of a kept posting's URL (src/openCheck.ts).
export type OpenStatus = "open" | "closed" | "unknown" | "not checked";
export type OpenResult = { status: OpenStatus; detail: string };

export type ClassifiedJob = Job & {
  eligibility: Eligibility;
  level: LevelResult;
  stack: StackMatch;
  employment: EmploymentKind;
  // Things to check before applying ("stretch: asks 2 years", "requires
  // German", "Python-heavy", ...). Any flag makes the verdict "Check".
  flags: Flag[];
  // Set by the still-open check after filtering; absent before it runs.
  open?: OpenResult;
};
