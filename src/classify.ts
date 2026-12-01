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
  KOSOVO_PLACE,
  LANGUAGE_IN_TITLE,
  LANGUAGE_OPTIONAL,
  LANGUAGE_WORDS,
  MAIN_LANGUAGE_MIN_WORDS,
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
  PYTHON_STRONG,
  PYTHON_TITLE,
  REMOTE_WORDS,
  REQUIRED_GERMAN_IN_GERMAN,
  REQUIRED_LANGUAGE,
  REQUIRED_SPANISH_IN_SPANISH,
  SAYS_REQUIRED,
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
  STALE_DATE,
  TS_OR_NODE,
  WHERE_COMPANY_HAS_PRESENCE,
  YEARS_OF_EXPERIENCE,
} from "./rules.ts";
import { config } from "./config.ts";
import type {
  ClassifiedJob,
  Eligibility,
  EmploymentKind,
  Flag,
  Job,
  LevelResult,
  RoleResult,
  StackMatch,
  WorkSetup,
} from "./types.ts";

type EligibilityInput = Pick<Job, "title" | "locationText" | "description" | "workplace">;

export function classifyEligibility(job: EligibilityInput): Eligibility {
  const location = job.locationText.trim();
  const shown = location || "(empty)";

  // 1. Not remote at all: kept only when the office is in Kosovo.
  const office: WorkSetup | null =
    job.workplace === "hybrid" || HYBRID.test(location)
      ? "Hybrid"
      : job.workplace === "onsite" || ON_SITE.test(location)
        ? "On-site"
        : null;
  if (office) {
    const kind = office === "Hybrid" ? "hybrid" : "on-site";
    if (!KOSOVO_PLACE.test(location)) return { verdict: "Not eligible", reason: kind, detail: shown, workSetup: office };
    const flag = DESCRIPTION_RED_FLAGS.find((r) => r.pattern.test(job.description));
    if (flag) {
      const detail = job.description.match(flag.pattern)?.[0] ?? flag.label;
      return { verdict: "Check", reason: `${kind} in Kosovo, but description says ${flag.label}`, detail, workSetup: office };
    }
    return { verdict: "Eligible", reason: `${kind} in Kosovo`, detail: location, workSetup: office };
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
    // "EMEA, where we have an office": only their office/entity countries.
    if (WHERE_COMPANY_HAS_PRESENCE.test(location)) return check("only where they have an office/entity", location);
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
  if (WHERE_COMPANY_HAS_PRESENCE.test(location)) {
    return { verdict: "Check", reason: "only where they have an office/entity", detail: location, workSetup: "" };
  }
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
const highest = (years: YearsCount[]): YearsCount | null =>
  years.length > 0 ? years.reduce((a, b) => (b.n > a.n ? b : a)) : null;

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
// Drop rules are checked first so they win over keep rules. Postings with no
// level and no years are kept (levelFlag marks them "Check").
export function levelDropReason(
  job: Pick<Job, "title" | "description" | "sourceSeniority">,
  dropFromYears = config.levelDropFromYears,
): string | null {
  const dropTitle = job.title.match(LEVEL_DROP_TITLE);
  if (dropTitle) return `title says ${dropTitle[0]}`;

  // Internships skip the years rule below.
  if (internshipSignal(job)) return internshipDropReason(job.description);

  // The source's own seniority label (Himalayas), e.g. ["Senior"]. "Mid-level"
  // alone is not a drop: if the years asked fit, I meet the requirement.
  const tag = job.sourceSeniority.join(", ");
  if (SOURCE_SENIOR.test(tag)) return `source says ${tag}`;

  // Highest REQUIRED "N years of experience" is the real requirement. Preferred
  // years never drop a posting.
  const max = highest(yearsAsked(job.description).required);
  if (max && max.n >= dropFromYears) return `asks for ${dropFromYears}+ years`;
  return null;
}

// "1.5", "2", "0.8" (10 months)
const formatYears = (n: number) => String(Math.round(n * 10) / 10);

// For a posting the Level filter KEEPS: a reason to check its level, or null
// when the level clearly fits. Kept postings requiring `stretchFromYears` or
// more get "stretch: asks N years"; postings with no level label and no years
// get "no level or years stated".
export function levelFlag(
  job: Pick<Job, "title" | "description" | "sourceSeniority">,
  stretchFromYears = config.levelStretchFromYears,
): Flag | null {
  if (internshipSignal(job)) return null; // their own Level value says it
  const { required, preferred } = yearsAsked(job.description);
  const max = highest(required);
  if (max) {
    return max.n >= stretchFromYears ? { reason: `stretch: asks ${formatYears(max.n)} years`, detail: max.text } : null;
  }
  const tag = job.sourceSeniority.join(", ");
  if (LEVEL_KEEP_TITLE.test(job.title) || SOURCE_KEEP.test(tag)) return null;
  const minPreferred = lowest(preferred);
  if (minPreferred && minPreferred.n <= LEVEL_MAX_YEARS) return null;
  if (minPreferred) {
    return { reason: `only preferred years stated (${formatYears(minPreferred.n)}+)`, detail: minPreferred.text };
  }
  const mid = job.title.match(MID_TITLE)?.[0] ?? (SOURCE_MID.test(tag) ? tag : null);
  if (mid) return { reason: "mid-level, no years stated", detail: mid };
  return { reason: "no level or years stated", detail: "" };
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
  return preferredInSentence(text, index) || preferredByHeading(text, index);
}

// The sentence itself marks the mention at text[index] as preferred.
function preferredInSentence(text: string, index: number): boolean {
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
  return false;
}

// The nearest heading above text[index] is a preferred one ("Nice to have:").
function preferredByHeading(text: string, index: number): boolean {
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

// ---------------------------------------------------------------------------
// Review flags (section 7 of rules.ts): reasons to keep a posting as "Check".
// ---------------------------------------------------------------------------

// Is this mention marked optional? PREFERRED_WORDS (same sentence, or a
// heading above), or a language-only word like "advantage" in the sentence.
// A sentence that itself says "required"/"must" is never optional.
function isOptionalMention(text: string, index: number, extra?: RegExp): boolean {
  if (preferredInSentence(text, index)) return true;
  const { before, rest } = sentenceAt(text, index);
  // Language-only words ("advantage", "von Vorteil") count in the same clause
  // only: "Fluent German required, Spanish an advantage" still requires German.
  if (extra) {
    const clause = (before.split(",").pop() ?? "") + (rest.split(",")[0] ?? "");
    if (extra.test(clause)) return true;
  }
  // Headings are a guess (see isPreferredYears); "required" in the sentence wins.
  if (SAYS_REQUIRED.test(before + rest)) return false;
  return preferredByHeading(text, index);
}

// One flag per required language: "requires German", "requires Polish".
// A language in the title ("Developer with French") counts as required.
export function languageFlags(description: string, title = ""): Flag[] {
  const found = new Map<string, string>();
  for (const m of title.matchAll(LANGUAGE_IN_TITLE)) {
    const lang = m.groups?.lang ?? m.groups?.lang2 ?? "";
    if (lang && !found.has(lang.toLowerCase())) found.set(lang.toLowerCase(), `title: ${m[0]}`);
  }
  for (const pattern of REQUIRED_LANGUAGE) {
    for (const m of description.matchAll(pattern)) {
      const lang = m.groups?.lang ?? "";
      // Must be written as a language name ("Polish", not "polish").
      if (!/^[A-Z]/.test(lang) || found.has(lang.toLowerCase())) continue;
      if (isOptionalMention(description, m.index, LANGUAGE_OPTIONAL)) continue;
      found.set(lang.toLowerCase(), m[0].replace(/\s+/g, " "));
    }
  }
  for (const m of description.matchAll(REQUIRED_GERMAN_IN_GERMAN)) {
    if (found.has("german") || isOptionalMention(description, m.index, LANGUAGE_OPTIONAL)) continue;
    found.set("german", m[0].replace(/\s+/g, " "));
  }
  for (const m of description.matchAll(REQUIRED_SPANISH_IN_SPANISH)) {
    if (found.has("spanish") || isOptionalMention(description, m.index, LANGUAGE_OPTIONAL)) continue;
    found.set("spanish", m[0].replace(/\s+/g, " "));
  }
  // Written mostly in another language: that language is required too.
  const main = mainLanguage(`${title}\n${description}`);
  if (main && main !== "English" && !found.has(main.toLowerCase())) {
    found.set(main.toLowerCase(), `posting is mostly in ${main}`);
  }
  return [...found].map(([lang, detail]) => ({
    reason: `requires ${lang.charAt(0).toUpperCase()}${lang.slice(1)}`,
    detail,
  }));
}

// The language most of the text is written in, by counting common short
// words (LANGUAGE_WORDS in rules.ts), or null when the text is too short or
// no language's words show up.
export function mainLanguage(text: string): string | null {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < MAIN_LANGUAGE_MIN_WORDS) return null;
  const counts = new Map<string, number>(Object.keys(LANGUAGE_WORDS).map((lang) => [lang, 0]));
  const lookup = new Map<string, string[]>();
  for (const [lang, list] of Object.entries(LANGUAGE_WORDS)) {
    for (const w of list) lookup.set(w, [...(lookup.get(w) ?? []), lang]);
  }
  for (const w of words) for (const lang of lookup.get(w) ?? []) counts.set(lang, (counts.get(lang) ?? 0) + 1);
  const [best, hits] = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a));
  return hits > 0 ? best : null;
}

// Required (not "nice to have") matches of a /g pattern in the text.
function requiredMatches(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].filter((m) => !isOptionalMention(text, m.index)).map((m) => m[0]);
}

// Strong Python is the main requirement and TypeScript/Node is missing or
// only a plus.
export function pythonHeavyFlag(job: Pick<Job, "title" | "description">): Flag | null {
  const strong = PYTHON_STRONG.flatMap((p) => requiredMatches(job.description, p));
  const inTitle = PYTHON_TITLE.test(job.title);
  if (strong.length === 0 && !inTitle) return null;
  // TS_OR_NODE has the g flag (for matchAll), so test the title with a copy.
  if (new RegExp(TS_OR_NODE.source, "i").test(job.title)) return null;
  if (requiredMatches(job.description, TS_OR_NODE).length > 0) return null;
  return { reason: "Python-heavy", detail: inTitle ? job.title : (strong[0] ?? "") };
}

// A launch, deadline or start date in a year before `now`'s year.
export function staleFlag(description: string, now: Date): Flag | null {
  for (const m of description.matchAll(STALE_DATE)) {
    if (Number(m.groups?.year) < now.getFullYear()) {
      return { reason: "possibly an old repost", detail: m[0].replace(/\s+/g, " ") };
    }
  }
  return null;
}

// Every review flag for a posting, in a fixed order.
export function reviewFlags(job: Job, now: Date): Flag[] {
  return [
    levelFlag(job),
    ...languageFlags(job.description, job.title),
    pythonHeavyFlag(job),
    staleFlag(job.description, now),
  ].filter((f): f is Flag => f !== null);
}

export function classify(job: Job, now = new Date()): ClassifiedJob {
  return {
    ...job,
    eligibility: classifyEligibility(job),
    level: classifyLevel(job),
    stack: matchStack(job),
    employment: classifyEmployment(job),
    flags: reviewFlags(job, now),
  };
}
