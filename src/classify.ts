// Pure functions: they take a Job and return a verdict with the reason.
// No network, no files, so they are easy to unit test.
import {
  BONUS_STACK,
  COMPANY_WITH_YEARS,
  COMPANY_YEARS_AFTER,
  COMPANY_YEARS_BEFORE,
  CORE_STACK,
  DESCRIPTION_RED_FLAGS,
  EMPLOYMENT_RULES,
  ENGINEERING_TITLE,
  EU_ONLY,
  EXCLUDED_LOCATIONS,
  HEADING_MAX_LENGTH,
  HEADING_WORDS,
  HYBRID,
  INTERN_GRADUATION_YEAR,
  INTERN_PAY_LATER,
  INTERN_STUDENT_FROM_YEAR,
  INTERN_STUDENT_ONLY,
  INTERN_UNPAID,
  INTERNSHIP,
  JUNIOR_TITLE,
  LEVEL_DROP_FROM_YEARS,
  LEVEL_DROP_TITLE,
  LEVEL_KEEP_TITLE,
  LEVEL_MAX_YEARS,
  MID_FROM_YEARS,
  MID_TITLE,
  MONTHS_FOLLOWED_BY,
  NOT_AN_OPENING,
  NUMBER_WORDS,
  NOT_AN_OPENING_TITLE,
  ON_SITE,
  OPEN_LOCATIONS,
  PAY_STATED,
  PREFERRED_WORDS,
  REMOTE_WORDS,
  ROLE_EXCLUDE,
  ROLE_INCLUDE,
  SAYS_REMOTE,
  SENIOR_FROM_YEARS,
  SENIOR_TITLE,
  SOURCE_JUNIOR,
  SOURCE_KEEP,
  SOURCE_MID,
  SOURCE_SENIOR,
  STACK_FALLBACK_MIN_CORE,
  YEARS_OF_EXPERIENCE,
} from "./rules.ts";
import type { ClassifiedJob, Eligibility, EmploymentKind, Job, LevelResult, RoleResult, StackMatch } from "./types.ts";

type EligibilityInput = Pick<Job, "title" | "locationText" | "description" | "workplace">;

export function classifyEligibility(job: EligibilityInput): Eligibility {
  const location = job.locationText.trim();
  const shown = location || "(empty)";

  // 1. Not remote at all.
  if (job.workplace === "hybrid" || HYBRID.test(location)) {
    return { verdict: "Not eligible", reason: "hybrid", detail: shown, workSetup: "Hybrid" };
  }
  if (job.workplace === "onsite" || ON_SITE.test(location)) {
    return { verdict: "Not eligible", reason: "on-site", detail: shown, workSetup: "On-site" };
  }

  // 2. A region in the title ("Engineer (AMER/APAC)") beats the location
  //    field, which is sometimes just "Global".
  const titleRegion = EXCLUDED_LOCATIONS.find((r) => r.pattern.test(job.title));
  if (titleRegion && !OPEN_LOCATIONS.some((r) => r.pattern.test(job.title))) {
    return {
      verdict: "Not eligible",
      reason: `title says ${titleRegion.label}`,
      detail: job.title,
      workSetup: titleRegion.workSetup,
    };
  }

  // 3. EU / Western Europe only: Kosovo is in neither. Checked before the open
  //    regions so "Europe (EU work permit required)" is not Eligible.
  if (EU_ONLY.pattern.test(location)) {
    return { verdict: "Check", reason: "EU only (Kosovo is not EU)", detail: location, workSetup: "Remote (EMEA)" };
  }

  // 4. Location names a region open to me -> Eligible, unless something
  //    else in the location, the workplace, or the description contradicts it.
  const open = OPEN_LOCATIONS.find((r) => r.pattern.test(location));
  const excluded = EXCLUDED_LOCATIONS.find((r) => r.pattern.test(location));
  if (open) {
    const check = (reason: string, detail: string): Eligibility => ({
      verdict: "Check",
      reason,
      detail,
      workSetup: open.workSetup,
    });
    // "Anywhere in the United States", "Worldwide (US timezones)".
    if (open.label === "Worldwide" && excluded) return check(`worldwide but mentions ${excluded.label}`, location);
    // Greenhouse never says remote/office in a field, so trust only the text.
    if (job.workplace === "unknown" && !SAYS_REMOTE.test(location)) return check("remote not stated", location);
    const flag = DESCRIPTION_RED_FLAGS.find((r) => r.pattern.test(job.description));
    if (flag) return check(`description says ${flag.label}`, job.description.match(flag.pattern)?.[0] ?? flag.label);
    return { verdict: "Eligible", reason: `location says ${open.label}`, detail: location, workSetup: open.workSetup };
  }

  // 5. Location names only places that are not open to me.
  if (excluded) {
    return {
      verdict: "Not eligible",
      reason: `restricted to ${excluded.label}`,
      detail: location,
      workSetup: excluded.workSetup,
    };
  }

  // 6. Nothing recognisable: never guess Eligible.
  const leftover = location.replace(REMOTE_WORDS, "").replace(/[^\p{L}]+/gu, "");
  if (leftover === "") {
    return { verdict: "Check", reason: "region not stated", detail: shown, workSetup: "" };
  }
  return { verdict: "Check", reason: "unrecognised location", detail: location, workSetup: "" };
}

type LevelInput = Pick<Job, "title" | "description" | "sourceSeniority"> & { salary?: string | null };

export function classifyLevel(job: LevelInput): LevelResult {
  // 0. Internships get their own Level value, flagged when pay isn't stated.
  const intern = internshipSignal(job);
  if (intern) {
    const paid = Boolean(job.salary) || (!INTERN_PAY_LATER.test(job.description) && PAY_STATED.test(job.description));
    return { level: paid ? "Internship" : "Internship, pay not stated", reason: intern.reason, detail: intern.detail };
  }

  // 1. Title is the strongest signal.
  const senior = job.title.match(SENIOR_TITLE);
  if (senior) return { level: "Senior", reason: "title", detail: senior[0] };
  const junior = job.title.match(JUNIOR_TITLE);
  if (junior) return { level: "Junior", reason: "title", detail: junior[0] };
  const mid = job.title.match(MID_TITLE);
  if (mid) return { level: "Mid", reason: "title", detail: mid[0] };

  // 2. REQUIRED "N+ years of experience" in the description. If several are
  //    mentioned, the highest one is the real requirement.
  const { required, preferred } = yearsAsked(job.description);
  if (required.length > 0) {
    const max = required.reduce((a, b) => (b.n > a.n ? b : a));
    const level = max.n >= SENIOR_FROM_YEARS ? "Senior" : max.n >= MID_FROM_YEARS ? "Mid" : "Junior";
    return { level, reason: "years of experience", detail: max.text };
  }

  // 3. The source's own seniority field (Himalayas only).
  const tag = job.sourceSeniority.join(", ");
  if (SOURCE_SENIOR.test(tag)) return { level: "Senior", reason: "source seniority", detail: tag };
  if (SOURCE_MID.test(tag)) return { level: "Mid", reason: "source seniority", detail: tag };
  if (SOURCE_JUNIOR.test(tag)) return { level: "Junior", reason: "source seniority", detail: tag };

  // 4. Only preferred years: 1 or less reads as Junior, same as the filter.
  const minPreferred = lowest(preferred);
  if (minPreferred && minPreferred.n <= LEVEL_MAX_YEARS) {
    return { level: "Junior", reason: "preferred years", detail: minPreferred.text };
  }

  return { level: "Not stated", reason: "no level signal", detail: "" };
}

type YearsCount = { n: number; text: string };

// Every "N years of experience" in the description, in years ("18 months" =
// 1.5), split into required and preferred (see PREFERRED_WORDS in rules.ts).
// Years about the company ("10+ years in business") are left out.
export function yearsAsked(description: string): { required: YearsCount[]; preferred: YearsCount[] } {
  const required: YearsCount[] = [];
  const preferred: YearsCount[] = [];
  for (const m of description.matchAll(YEARS_OF_EXPERIENCE)) {
    const { n: number = "", unit = "" } = m.groups ?? {};
    const count = NUMBER_WORDS[number.toLowerCase()] ?? Number(number);
    const months = /^mo/i.test(unit);
    const n = months ? count / 12 : count;
    const after = description.slice(m.index + m[0].length);
    if (months && !/experience$/i.test(m[0]) && !MONTHS_FOLLOWED_BY.test(after)) continue;
    if (isCompanyYears(description, m.index, m[0].length)) continue;
    (isPreferredYears(description, m.index) ? preferred : required).push({ n, text: m[0].replace(/\s+/g, " ") });
  }
  return { required, preferred };
}

const lowest = (years: YearsCount[]): YearsCount | null =>
  years.length > 0 ? years.reduce((a, b) => (b.n < a.n ? b : a)) : null;

// Does the title or the source's label say internship? See INTERNSHIP in rules.ts.
export function internshipSignal(job: Pick<Job, "title" | "sourceSeniority">): { reason: string; detail: string } | null {
  const title = job.title.match(INTERNSHIP);
  if (title) return { reason: "title", detail: title[0] };
  const tag = job.sourceSeniority.find((t) => INTERNSHIP.test(t));
  return tag ? { reason: "source seniority", detail: tag } : null;
}

// Internship postings: dropped when only current students can apply or when
// unpaid, kept otherwise. See section 2 of rules.ts.
export function internshipDropReason(description: string): string | null {
  if (INTERN_STUDENT_ONLY.test(description)) return "internship for current students";
  for (const m of description.matchAll(INTERN_GRADUATION_YEAR)) {
    if (Number(m.groups?.year) >= INTERN_STUDENT_FROM_YEAR) return "internship for current students";
  }
  if (INTERN_UNPAID.test(description)) return "internship is unpaid";
  return null;
}

// Level filter: returns why a posting is dropped, or null to keep it.
// Drop rules are checked first so they win over keep rules.
export function levelDropReason(job: Pick<Job, "title" | "description" | "sourceSeniority">): string | null {
  const dropTitle = job.title.match(LEVEL_DROP_TITLE);
  if (dropTitle) return `title says ${dropTitle[0]}`;

  // Internships skip the years rule below.
  if (internshipSignal(job)) return internshipDropReason(job.description);

  // The source's own seniority label (Himalayas), e.g. ["Senior"]. "Mid-level"
  // alone is not a drop: if the years asked fit, I meet the requirement.
  const tag = job.sourceSeniority.join(", ");
  if (SOURCE_SENIOR.test(tag)) return `source says ${tag}`;

  // Highest REQUIRED "N years of experience" is the real requirement. Preferred
  // years never drop a posting (see LEVEL_MAX_YEARS in rules.ts).
  const { required, preferred } = yearsAsked(job.description);
  const maxRequired = required.length > 0 ? Math.max(...required.map((y) => y.n)) : null;
  if (maxRequired !== null && maxRequired >= LEVEL_DROP_FROM_YEARS) return `asks for ${LEVEL_DROP_FROM_YEARS}+ years`;

  if (LEVEL_KEEP_TITLE.test(job.title)) return null;
  if (SOURCE_KEEP.test(tag)) return null;
  if (maxRequired !== null) return null;
  // No required years: a lowest preferred count of 1 or less keeps it.
  const minPreferred = lowest(preferred);
  if (minPreferred && minPreferred.n <= LEVEL_MAX_YEARS) return null;
  return "no level or years stated";
}

// A sentence ends at a newline, ";" or a "." followed by a space ("Node.js" is
// one word).
const SENTENCE_END = /[;\n]|\.(?=\s|$)/g;

// The sentence around text[index], split there: `before` is the sentence up to
// index, `rest` runs from index to the end of the sentence.
function sentenceAt(text: string, index: number): { before: string; rest: string } {
  const head = text.slice(0, index);
  const tail = text.slice(index);
  const ends = [...head.matchAll(SENTENCE_END)];
  const start = ends.length > 0 ? ends[ends.length - 1].index + 1 : 0;
  const end = tail.search(SENTENCE_END);
  return { before: head.slice(start), rest: end === -1 ? tail : tail.slice(0, end) };
}

// Is the years count at text[index] (length `length`) about the company, not
// the candidate? See COMPANY_YEARS_* in rules.ts.
export function isCompanyYears(text: string, index: number, length: number): boolean {
  const { before, rest } = sentenceAt(text, index);
  if (COMPANY_YEARS_AFTER.test(rest.slice(length)) || COMPANY_YEARS_BEFORE.test(before)) return true;
  return COMPANY_WITH_YEARS.test(before) && !/\byou/i.test(before + rest);
}

// Is the years count starting at text[index] marked as preferred ("nice to
// have", "a plus", ...)? See PREFERRED_WORDS in rules.ts.
export function isPreferredYears(text: string, index: number): boolean {
  // `rest` runs from the years to the end of the sentence, so a word inside
  // the match counts too ("3+ years of preferred experience").
  const { before, rest } = sentenceAt(text, index);
  if (PREFERRED_WORDS.test(before)) return true;

  // After the years: no comma between, and a bracket only if the word opens it.
  const word = rest.match(PREFERRED_WORDS);
  if (word) {
    const gap = rest.slice(0, word.index);
    if (!gap.includes(",") && (!gap.includes("(") || /^[^(]*\(\s*$/.test(gap))) return true;
  }

  // Nearest heading above the years' line decides the section. A bullet line
  // is only a heading if it ends with ":" ("- Ideally a CS degree" is not).
  const linesAbove = text.slice(0, index).split("\n").slice(0, -1).reverse();
  for (const raw of linesAbove) {
    const trimmed = raw.trim();
    const line = trimmed.replace(/^[-•*–·]\s*/, "");
    if (line === "" || line.length > HEADING_MAX_LENGTH) continue;
    if (line !== trimmed && !line.endsWith(":")) continue;
    if (line.endsWith(":") || (!line.includes(":") && HEADING_WORDS.test(line))) return PREFERRED_WORDS.test(line);
  }
  return false;
}

// Talent pools and future positions: returns why it's not a real opening, or
// null. See section 6 of rules.ts.
export function notAnOpeningReason(job: Pick<Job, "title" | "description">): string | null {
  const hit =
    job.title.match(NOT_AN_OPENING_TITLE) ?? job.title.match(NOT_AN_OPENING) ?? job.description.match(NOT_AN_OPENING);
  return hit ? `says "${hit[0].toLowerCase()}"` : null;
}

// Is the title in my lane? See section 4 of rules.ts.
export function classifyRole(job: Pick<Job, "title" | "description">): RoleResult {
  const excluded = ROLE_EXCLUDE.find((r) => r.pattern.test(job.title));
  if (excluded) return { decision: "drop", reason: `excluded: ${excluded.label}` };
  const included = ROLE_INCLUDE.find((r) => r.pattern.test(job.title));
  if (included) return { decision: "keep", reason: included.label };

  // Second chance: an Engineer/Developer title with a strong stack match.
  const coreInDescription = CORE_STACK.filter((r) => r.pattern.test(job.description)).map((r) => r.label);
  if (ENGINEERING_TITLE.test(job.title) && coreInDescription.length >= STACK_FALLBACK_MIN_CORE) {
    return { decision: "check", reason: `stack in description: ${coreInDescription.join(", ")}` };
  }
  return { decision: "drop", reason: "not in my lane" };
}

export function matchStack(job: Pick<Job, "title" | "description" | "tags">): StackMatch {
  const text = [job.title, job.tags.join(" "), job.description].join("\n");
  return {
    core: CORE_STACK.filter((r) => r.pattern.test(text)).map((r) => r.label),
    bonus: BONUS_STACK.filter((r) => r.pattern.test(text)).map((r) => r.label),
  };
}

export function classifyEmployment(job: Pick<Job, "employmentType" | "title">): EmploymentKind {
  const text = `${job.employmentType} ${job.title}`;
  return EMPLOYMENT_RULES.find((r) => r.pattern.test(text))?.kind ?? "Not stated";
}

export function classify(job: Job): ClassifiedJob {
  return {
    ...job,
    eligibility: classifyEligibility(job),
    level: classifyLevel(job),
    stack: matchStack(job),
    employment: classifyEmployment(job),
  };
}
