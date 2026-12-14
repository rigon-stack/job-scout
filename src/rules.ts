// All filter rules in one place. Edit the lists below to change what gets kept.
// Patterns are regular expressions. `\b` means "word boundary", so /\bnode\b/
// matches "Node" but not "nodes". The `i` flag means case-insensitive; patterns
// WITHOUT `i` (like /\bUS\b/) are case-sensitive on purpose, so "US" does not
// match the word "us".

import type { EmploymentKind, WorkSetup } from "./types.ts";

type Rule = { label: string; pattern: RegExp };

// ---------------------------------------------------------------------------
// 1. ELIGIBILITY: can I (based in Kosovo, not EU) apply?
// Only the job's LOCATION can make a job "Eligible". The description can only
// make it worse (Eligible -> Check), never better.
// ---------------------------------------------------------------------------

// Location says this job is open to me. First match wins, so order matters.
// "Worldwide" words are only trusted when the location names no restricted
// place too ("Anywhere in the United States" is Check, not Eligible).
// Kosovo, or a city in Kosovo, in Albanian or Serbian spelling. `\p{L}` instead
// of `\b` because `\b` doesn't see "ë"/"ć" as letters ("Prishtinë").
export const KOSOVO_PLACE =
  /(?<!\p{L})(kosovo|kosova|kosovë|prishtin[aeë]|pri[sš]tina|prizren|pej[aë]|pe[cć]|gjakov[aeë]|[dđ]akovica|mitrovic[aeë]|ferizaj|uro[sš]evac|gjilan|gnjilane|podujev[aeë]|vushtrri|suharek[aeë]|rahovec|fush[eë] kosov[aeë]|lipjan|drenas|malishev[aeë]|skenderaj|de[cç]an|istog|dragash|obiliq|shtime|ka[cç]anik)(?!\p{L})/iu;

export const OPEN_LOCATIONS: Array<Rule & { workSetup: WorkSetup }> = [
  { label: "Worldwide", pattern: /\b(worldwide|anywhere|global(ly)?|international)\b/i, workSetup: "Remote (worldwide)" },
  { label: "Kosovo", pattern: KOSOVO_PLACE, workSetup: "Remote (EMEA)" },
  { label: "Balkans", pattern: /\bbalkans?\b/i, workSetup: "Remote (EMEA)" },
  { label: "EMEA", pattern: /\bemea\b/i, workSetup: "Remote (EMEA)" },
  { label: "Europe", pattern: /\beurope\b/i, workSetup: "Remote (EMEA)" },
];

// Parts of Europe I may NOT be able to work in (Kosovo is not in the EU or
// Western Europe). Checked BEFORE the open list, so "Europe (EU only)" is Check.
export const EU_ONLY: Rule = {
  label: "EU / Western Europe only",
  pattern: /\bEU\b|\beuropean union\b|\bwestern europe\b|\bschengen\b/i,
};

// Location limited to the countries where the company already has an office
// or legal entity: "EMEA, where we have an office", "Countries where we have
// entities", "in countries where we operate". Kosovo is rarely one of them, so
// the job is "Check", never Eligible, even when it names an open region.
export const WHERE_COMPANY_HAS_PRESENCE =
  /\b(?:where|in which)\s+(?:we|the company)\s+(?:currently\s+|already\s+)?(?:have|has|operate|employ|hire)\b|\bcountries\s+(?:where|in which)\b|\b(?:our|existing)\s+(?:offices?|entit(?:y|ies)|hubs?)\b/i;

// Places that are NOT open to me. A job whose location mentions only these
// (and nothing from OPEN_LOCATIONS) is "Not eligible". First match wins, so
// LatAm comes before the broader "Americas".
export const EXCLUDED_LOCATIONS: Array<Rule & { workSetup: WorkSetup }> = [
  { label: "LatAm", pattern: /\b(latam|latin america|south america|central america|brazil|mexico|argentina|colombia|chile|peru)\b/i, workSetup: "" },
  { label: "US", pattern: /\b(US|USA)\b|\bU\.S\.(A\.)?(?!\w)/, workSetup: "Remote (US only)" }, // case-sensitive
  { label: "US", pattern: /\bunited states\b|\bamericas?\b|\bamer\b|\bnorth(ern)? america\b/i, workSetup: "Remote (US only)" },
  { label: "Canada", pattern: /\bcanada\b/i, workSetup: "" },
  { label: "India", pattern: /\bindia\b/i, workSetup: "" },
  { label: "APAC", pattern: /\b(apac|asia|australia|new zealand|singapore|japan|philippines|pakistan)\b/i, workSetup: "" },
  { label: "UK", pattern: /\b(UK|GB|united kingdom|england|london)\b/i, workSetup: "" },
  {
    label: "single country",
    pattern:
      /\b(germany|deutschland|france|spain|italy|netherlands|poland|portugal|ireland|sweden|denmark|norway|finland|switzerland|austria|belgium|czechia|romania|greece|israel|turkey|berlin|munich|paris|amsterdam|stockholm)\b/i,
    workSetup: "",
  },
];

// Location text that just means "remote" without saying where.
// (Has the `g` flag for .replace(); don't use it with .test().)
export const REMOTE_WORDS = /\b(remote|remoto|job|fully|100%|only|work from home|wfh)\b/gi;

// Location or API field saying the job is not remote. Hybrid and on-site jobs
// are kept only when the location is in Kosovo (KOSOVO_PLACE).
export const HYBRID = /\bhybrid\b/i;
export const ON_SITE = /\b(on[- ]?site|in[- ]office|office[- ]based)\b/i;
// Greenhouse has no remote/office field, so its location must say "remote".
export const SAYS_REMOTE = /\bremote\b|\bworldwide\b|\banywhere\b/i;

// Places that a description may restrict a job to. Used by the red flags
// below. `(?!\w)` instead of `\b` so that "U.S." followed by a space matches.
const RESTRICTED_PLACE =
  "(?:the )?(?:US|USA|U\\.S\\.(?:A\\.)?|United States|North America|Canada|UK|United Kingdom|EU|European Union|" +
  "Germany|France|Spain|Netherlands|Poland|Portugal|Ireland|India|Brazil)(?!\\w)";

// Phrases in the DESCRIPTION that suggest a location restriction even when the
// location field looks open. They downgrade "Eligible" to "Check".
// This list can never be complete: "Eligible" means "looks open and no known
// red flag found", so still read the posting before applying.
export const DESCRIPTION_RED_FLAGS: Rule[] = [
  {
    label: "must be based in a specific place",
    // "must currently reside in Spain", "must be located within the US",
    // "requires you to be based in Texas": ANY place counts, unless the same
    // sentence also names a region open to me ("in the Americas, Europe, or Israel").
    pattern:
      /(must|requir(e|es|ed) (you )?to|need to) (\w+ ){0,2}(be )?(based|located|resid(e|ing)|liv(e|ing)) (in|within) (?![^.\n]{0,80}\b(europe|emea|kosovo|balkans|anywhere|worldwide)\b)/i,
  },
  {
    label: "US working hours required",
    // "EST hours required", "must overlap with PST", "US time zones only".
    // Case-sensitive so the words "est"/"pt" inside other text don't match.
    pattern:
      /\b(EST|EDT|PST|PDT|CST|CDT|ET|PT|CT|US (Eastern|Central|Pacific))( time ?zone| hours| working hours| business hours)?[^.\n]{0,30}\b(required|mandatory|only)\b|\b(must|required to|need to) (work|overlap|be available)[^.\n]{0,40}\b(EST|EDT|PST|PDT|ET|PT|US (Eastern|Central|Pacific)|US time ?zones?|US business hours)\b|\bUS time ?zones? only\b/,
  },
  {
    label: "needs local work authorization",
    pattern: new RegExp(`\\b(authori[sz]ed|authori[sz]ation|eligible|right) to work in ${RESTRICTED_PLACE}`, "i"),
  },
  { label: "US work authorization", pattern: /\b(US|U\.S\.) work authori[sz]ation\b/ },
  { label: "citizenship required", pattern: /\b(US|U\.S\.|EU|UK) citizen(s|ship)?\b/ },
  { label: "EU work permit", pattern: /\bEU (work permit|passport)\b/ },
  // Case-sensitive so "join us only if…" doesn't match.
  { label: "US/UK only", pattern: /\b(US|USA|UK)[- ]only\b|\b(US|UK)[- ]based candidates\b|\bin the (US|USA) (and Canada )?only\b/ },
];

// ---------------------------------------------------------------------------
// 2. LEVEL: Junior / Mid / Senior / Not stated
// Checked in this order: title -> "N+ years" in description -> source's own
// seniority field (Himalayas). First hit wins.
// ---------------------------------------------------------------------------

export const SENIOR_TITLE =
  /\b(senior|sr\.?|experienced|staff|lead(er)?|principal|head of|director|vp|vice president|architect|manager|expert)\b/i;
export const JUNIOR_TITLE = /\b(junior|jr\.?|graduate|grad|entry[- ]level|trainee|apprentice|associate)\b/i;
export const MID_TITLE = /\b(mid[- ]?level|mid|intermediate)\b|\bII\b/i;

// Years of experience for the CSV Level column only (4+ = Senior, 2+ = Mid).
// The Level filter below has its own rule: the years asked decide: keep under
// 2 years, drop 2+. Both read the years the same way: only REQUIRED
// years count, the highest one wins, and in a range the lower bound counts.
export const SENIOR_FROM_YEARS = 4;
export const MID_FROM_YEARS = 2;

// Matches any "N years": "3-5 years of experience", "at least 4 years'
// experience", "5+ yrs", "Minimum 2 years of professional software development",
// "2 years working with React", "At least two years of experience",
// "Minimum of three (3) years", "3 (three) years", "3-plus years", "2 or more
// years". Numbers can be digits, decimals ("1.5 years") or the words one to
// ten, and months count too ("18 months" = 1.5 years). The first number is the
// one that counts. Not years asked: "5 years ago", "3 years old", "over the
// past 3 years", "within 2 years", contract lengths ("a commitment of at least
// 1 year", "a contract of 2 years"), caps ("less than 5 years", "up to 2
// years"), leave ("6 months of paid parental leave") and study lengths ("a
// two (2) years program", "two years of your studies").
const NUMBER = String.raw`\d{1,2}(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten`;
// What joins a range's two numbers: hyphen, en/em dash, non-breaking hyphen,
// minus sign, "~", "to", "or", and the en/em dash as RemoteOK sometimes sends it
// (UTF-8 read as Latin-1: "2â\x80\x933 years"). Without these, "1—3 years"
// was read as "3 years" and dropped.
const RANGE_JOIN = String.raw`(?:-|–|—|‐|‑|‒|−|~|â\x80[\x93\x94]|\bto\b|\bor\b)`;
export const YEARS_OF_EXPERIENCE = new RegExp(
  String.raw`(?<!\b(?:past|last|next|within|first|every|after)\s+)` +
    String.raw`(?<!\b(?:commitment|contract|term|duration|period|engagement|assignment)\s+(?:of\s+|for\s+)?(?:at least\s+|a minimum of\s+|minimum\s+)?)` +
    // A cap is not a minimum: "less than five (5) years", "up to 2 years".
    String.raw`(?<!\b(?:less than|fewer than|no more than|up to|under)\s+)` +
    // Never start at a range's second number ("after 6-12 months" is not "12
    // months"), and (?<![\d.]) so "1.5 years" is never read as "5 years".
    String.raw`(?<!(?:\d|\b(?:${NUMBER}))\s*${RANGE_JOIN}\s*)(?<![\d.])\b(?<n>${NUMBER})\s*(?:\(\s*(?:${NUMBER})\s*\)\s*)?(?:\+|-?\s*plus\b|or more\b)?\s*` +
    String.raw`(?:${RANGE_JOIN}\s*(?:${NUMBER})\s*\+?\s*)?` +
    String.raw`(?<unit>years?|yrs?|months?)\b(?!\s+(?:ago|old|later|from now|in a row|running)\b)` +
    String.raw`(?!\s+(?:of\s+)?(?:fully\s+)?(?:paid\s+)?(?:parental|maternity|paternity|leave|sabbatical|probation(?:ary)?|notice|severance|runway|program(?:me)?|degree|course|diploma|(?:your\s+)?stud(?:y|ies))\b)` +
    String.raw`['’]?\+?(?:\s+(?:of\s+)?(?:[\w/.+-]+\s+){0,4}?experience\b)?`,
  "gi",
);
// Months are often not experience ("after 6-12 months", "a 12 month FTC",
// "Planned duration: 6 months"), so a month count only counts when it says
// "experience" or goes on with "in/of/working with…" ("12+ months in a
// closing role", "18 months of React").
export const MONTHS_FOLLOWED_BY = /^\s+(?:in|of|working|with|as|building|using|developing|shipping)\b/i;
export const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

// Years about the COMPANY, not the candidate, never count (at any number):
// - after the years: "10+ years in business", "for over 10 years we have…"
// - before the years: "we bring 10 years of experience", "we've been in
//   business for over 10 years"
// - "With over 20 years of experience in design, Teravision offers…": "with
//   over/more than N years" in a sentence that never says "you".
// "10+ years of experience" on its own is about the candidate and counts.
export const COMPANY_YEARS_AFTER = /^,?\s*(?:in business|of business|in operation|we\b|we['’](?:ve|re)\b|our\b)/i;
export const COMPANY_YEARS_BEFORE =
  /\b(?:we|our (?:company|team|firm|agency|founders?))\s*(?:have|has|bring|brings|['’]ve)\b(?:\s+[\w-]+){0,3}\s+$|\bin business\b[^.;\n]*$/i;
export const COMPANY_WITH_YEARS = /\bwith\s+(?:over|more than|nearly|almost)\s+$/i;
// "25 years of history", "20 years of innovation": a company's age, never a
// requirement.
export const COMPANY_YEARS_NOUN =
  /^\s+(?:of\s+)?(?:(?:proven|successful|combined|collective)\s+)?(?:history|heritage|legacy|existence|operations?|growth|success|innovation|excellence|track record|trust|partnerships?|serving|service to)\b/i;
// Years only count when they are about the candidate. A sentence is about the
// candidate when it says so (CANDIDATE_WORDS anywhere in it), or when the
// years open the sentence or follow a label ("5+ years of React", "- 3 years
// in fintech", "Experience: 2+ years"). Otherwise, if the
// words before the years name the company, its product or its clients
// (COMPANY_SUBJECT_WORDS), the years are about them:
//   "VELTARA ... bringing Halvex and Orrin Clinical together, combining more than
//   25 years of experience in clinical development" -> not counted.
export const CANDIDATE_WORDS =
  /\b(?:you|your|you['’](?:ll|ve|re|d)|candidates?|applicants?|someone|person|individuals?|hire|looking for|seeking|requires?|required|requirements?|minimum|min\.|at least|must|need(?:s|ed)?|ideal(?:ly)?|should|qualifications?|proven|demonstrated|hands[- ]on|professional)\b/i;
export const COMPANY_SUBJECT_WORDS =
  /\b(?:we|we['’](?:ve|re)|us|our|company|companies|combin(?:e|es|ed|ing)|bring(?:s|ing)?|brought|together|founded|history|heritage|legacy|clients?|customers?|partners?|track record|decades?|organi[sz]ations?|firm|agency|brand|business|products?|platform|team of|experts|is the|has been|have been)\b/i;

// Years marked with these words are preferred, not required:
// - under a heading with the word ("Preferred Qualifications", "Bonus If You:")
// - before the years in the same sentence ("Ideally 3+ years", "Nice to have: 2+ years")
// - after the years in the same sentence with no comma or bracket between
//   ("3+ years Node preferred", "2+ years nice to have"), or as the first word
//   in a bracket ("2+ years experience (preferred)"). After a comma the word is
//   about a detail, not the years: "5+ years, with Golang preferred" counts.
export const PREFERRED_WORDS = /\b(preferred|preferably|nice[- ]to[- ]haves?|a plus|bonus|ideally)\b/i;
// A heading line: short, and either ends with ":" or is a known heading with
// no ":" at all ("Preferred Qualifications", "Who You Are"). A bullet line
// ("- Ideally a CS degree") is only a heading if it ends with ":".
export const HEADING_MAX_LENGTH = 60;
export const HEADING_WORDS =
  /^(preferred|bonus|nice[- ]to[- ]haves?|ideally|(language )?requirements?|languages?|(minimum|basic|required|preferred) qualifications|qualifications|what (you'll|you will) (bring|need)|what we('re| are) looking for|who you are|about (you|the role)|you (are|have|bring)|must[- ]haves?)\b/i;

// Level FILTER (pipeline "Level" step). Separate from the Level column above.
// Drop wins over keep: "Senior Associate" and a "Junior" title asking for 3+
// years are dropped. Postings with no level and no years are KEPT as "Check".
// Always-drop words: senior, sr, lead, staff, principal, head, manager, director.
// "Mid-level"/"Intermediate" and "Founding" titles are not in this list: the
// years decide. Internships are not in it either: they have their own rule below.
export const LEVEL_DROP_TITLE =
  /\b(senior|sr\.?|lead|staff|principal|head|manager|director)\b/i;
export const LEVEL_KEEP_TITLE = /\b(junior|jr\.?|entry([- ]level)?|graduate|new[- ]grad|associate)\b/i;
// The years threshold is in config.ts (levelDropFromYears, levelStretchFromYears).
// For a range like "1-3 years" the lower bound counts: that's the minimum they
// ask. Only REQUIRED years can drop a posting.
// With no required years, a Junior/Entry label or a lowest preferred count of
// LEVEL_MAX_YEARS or less is a clear level; anything else is kept as "Check".
export const LEVEL_MAX_YEARS = 1;

// Internships: a title or source label with "intern"/"internship". They skip
// the years rule above and are kept unless the posting is for current students
// only or unpaid. Checked in this order against the description.
export const INTERNSHIP = /\bintern(ship)?s?\b/i;
export const INTERN_STUDENT_ONLY =
  /\b(currently (pursuing|enrolled)|must be enrolled|current students?|returning to (school|university|college)|penultimate year)\b/i;
// "graduating in 2027", "expected graduation: May 2028". Years from this one on
// mean I'd have to still be a student.
export const INTERN_GRADUATION_YEAR = /\bgraduat(e|es|ing|ion)\b[^.\n]{0,30}?\b(?<year>20\d\d)\b/gi;
export const INTERN_STUDENT_FROM_YEAR = 2027;
// Also "no stipend", "Compensation: N/A", "Stipend: not provided". "Salary:
// not stated" is unknown pay, not unpaid, and "no pay for the first month" or
// "Stipend: None initially" means pay starts later, so neither is dropped.
const PAY_WORD = String.raw`(?:compensation|stipend|salary|pay)`;
const NO_PAY = String.raw`(?:no ${PAY_WORD}|${PAY_WORD}\s*:\s*(?:none|n\/a|not (?:provided|offered|paid)))\b`;
const PAY_LATER = String.raw`\s+(?:(?:for|during|in)\s+the\s+first|initially|at first|until)\b`;
export const INTERN_UNPAID = new RegExp(
  String.raw`\b(?:unpaid|for credit only|volunteer(?:s|ing)?|${NO_PAY}(?!${PAY_LATER}))\b`,
  "i",
);
// The kept "pay starts later" postings. Their Level is "Internship, pay not
// stated", since "stipend" there would otherwise count as pay stated.
export const INTERN_PAY_LATER = new RegExp(String.raw`\b${NO_PAY}${PAY_LATER}`, "i");
// Any sign of pay, when the API's salary field is empty.
export const PAY_STATED =
  /\b(paid|salary|stipend|compensation|wage|per (hour|month|year)|hourly|monthly|USD|EUR|GBP)\b|[$€£]\s?\d/i;

// Values from Himalayas' `seniority` field.
export const SOURCE_SENIOR = /senior|manager|director|executive|lead/i;
export const SOURCE_MID = /mid/i;
export const SOURCE_JUNIOR = /entry|junior|intern/i;
// Level FILTER on the same field: a Senior label drops the posting, a Mid-level
// label alone does not (the years decide); an Entry-level/Junior label is a keep signal.
export const SOURCE_KEEP = /entry|junior/i;

// ---------------------------------------------------------------------------
// 3. STACK: which of my skills the job mentions (title + tags + description)
// A job needs at least one CORE match to be kept. BONUS matches are listed
// in Notes but are not enough on their own (lots of sales jobs mention "AI").
// To make AI/LLM count as core, move that line into CORE_STACK.
// ---------------------------------------------------------------------------

export const CORE_STACK: Rule[] = [
  { label: "TypeScript", pattern: /\btypescript\b/i },
  { label: "React", pattern: /\breact(\.?js)?\b/i },
  { label: "Next.js", pattern: /\bnext\.?js\b/i },
  // (?<![-\w]) skips "multi-node" (GPU clusters); "TS/Node" still matches.
  { label: "Node", pattern: /(?<![-\w])node(\.?js)?\b/i },
  { label: "PostgreSQL", pattern: /\bpostgres(ql)?\b/i },
];

export const BONUS_STACK: Rule[] = [
  { label: "NestJS", pattern: /\bnest\.?js\b/i },
  { label: "Python", pattern: /\bpython\b/i },
  { label: "AI/LLM", pattern: /\b(AI|LLMs?|GenAI|OpenAI|Anthropic|RAG)\b|\bmachine learning\b/ },
  { label: "Growth/Product eng", pattern: /\b(growth|product) engineer(ing)?\b/i },
];

// ---------------------------------------------------------------------------
// 4. ROLE: is the title in my lane? Matched against the job TITLE only.
// A title is kept only if it matches ROLE_INCLUDE and does NOT match
// ROLE_EXCLUDE. Exclude wins: "Backend Security Engineer" is dropped.
// Titles matching neither ("Release Engineer", "Platform Engineer") are
// dropped as "not in my lane".
// ---------------------------------------------------------------------------

export const ROLE_INCLUDE: Rule[] = [
  { label: "full stack", pattern: /\bfull[- ]?stack\b/i },
  { label: "frontend", pattern: /\bfront[- ]?end\b/i },
  { label: "backend", pattern: /\bback[- ]?end\b/i },
  { label: "product engineer", pattern: /\bproduct engineer/i },
  { label: "software engineer", pattern: /\bsoftware (engineer|developer)/i },
  // "Next.js Developer", "TypeScript Engineer", "Web Developer", ...
  { label: "web/JS developer", pattern: /\b(web|javascript|typescript|react|node(\.?js)?|next\.?js) (engineer|developer)/i },
  { label: "AI/automation engineer", pattern: /\b(ai|llm|automation)( agent| automation| application)? (engineer|developer)/i },
  { label: "developer relations", pattern: /\bdeveloper relations\b|\bdevrel\b/i },
];

// Titles outside my usual lane that I still want to see: kept, but always as
// "Check" with ROLE_OUTSIDE_LANE_NOTE, never Eligible. ROLE_EXCLUDE still wins
// ("Pre-Sales Solutions Engineer", "Sales Engineer" stay dropped), except for
// the junior ML rule, which is checked before the data science exclusion.
export const ROLE_OUTSIDE_LANE_NOTE = "title outside my usual lane, read in full";
export const ROLE_OUTSIDE_LANE: Rule[] = [
  { label: "forward deployed / deployment / delivery engineer", pattern: /\bforward[- ]deploy(ed|ment)\b|\b(deployment|delivery) engineer/i },
  { label: "solutions engineer", pattern: /\bsolutions? engineer/i },
  { label: "applied AI / AI automation / AI orchestrator", pattern: /\b(ai automation|ai orchestrator|applied ai)\b/i },
  { label: "developer advocate", pattern: /\bdeveloper advocate\b/i },
];
// Only with "junior": "Machine Learning Engineer" alone stays excluded.
export const ROLE_JUNIOR_ML = /\bjunior\b.*\b(machine learning|ml) engineer/i;

// Second chance for titles in neither list ("Supalite Engineer"): an
// Engineer/Developer title whose DESCRIPTION mentions at least this many
// CORE_STACK keywords is kept, but always as "Check" so I look at it myself.
export const ENGINEERING_TITLE = /\b(engineer|developer)\b/i;
export const STACK_FALLBACK_MIN_CORE = 2;

export const ROLE_EXCLUDE: Rule[] = [
  { label: "security", pattern: /\b(security|devsecops|cyber|penetration|pentest)/i },
  { label: "FinOps", pattern: /\bfinops\b/i },
  { label: "platform engineer", pattern: /\bplatform engineer/i },
  { label: "design", pattern: /\bdesign(er)?\b/i },
  { label: "data science / ML research", pattern: /\b(data scien|machine learning|ml (engineer|research)|research (scientist|engineer))/i },
  { label: "support", pattern: /\bsupport\b/i },
  { label: "QA / testing", pattern: /\b(qa|quality assurance|test(ing)? (engineer|automation)|sdet)\b/i },
  { label: "sales / account mgmt", pattern: /\b(sales|account (executive|manager|management))\b/i },
  { label: "recruiting / marketing", pattern: /\b(recruit(er|ing)|marketing manager|customer success)\b/i },
];

// ---------------------------------------------------------------------------
// 5. EMPLOYMENT TYPE: I want full-time or contract.
// Checked against the API's employment field + title. First match wins.
// ---------------------------------------------------------------------------

export const EMPLOYMENT_RULES: Array<{ kind: "Internship" | "Contract" | "Full-time" | "Part-time"; pattern: RegExp }> = [
  { kind: "Internship", pattern: /\b(intern(ship)?|trainee(ship)?|praktikum|working student|werkstudent|student)\b/i },
  // "Full or part time" (Arbeitnow) is open to full-time, so check it before part-time.
  { kind: "Full-time", pattern: /\bfull or part[- ]?time\b/i },
  // Part-time before Full-time/Contract: "Part-time permanent" is part-time.
  { kind: "Part-time", pattern: /\bpart[- _]?time\b|\bparttime\b|\bteilzeit\b|\bnebentätigkeit\b/i },
  { kind: "Contract", pattern: /\b(contract(or)?|freelance|temporary|fixed[- ]term|short[- ]term)\b/i },
  { kind: "Full-time", pattern: /\bfull[- _]?time\b|\bfulltime\b|\bpermanent\b|\bemployee\b/i },
];

// Employment kinds that get dropped.
export const EXCLUDED_EMPLOYMENT: EmploymentKind[] = ["Part-time", "Internship"];

// ---------------------------------------------------------------------------
// 6. REAL OPENING: talent pools and "we might hire later" posts.
// NOT_AN_OPENING in the DESCRIPTION drops the posting. In the TITLE it, and the
// talent pool / general application words, only mark it "Check". Talent
// pool/community in the description is ignored: real postings often mention
// one in passing ("join our talent community", "our voice talent pool").
// ---------------------------------------------------------------------------

// Only the DESCRIPTION can drop a posting here. The same words in the TITLE
// are a title-only decision, so they keep the posting as "Check" instead
// (NOT_AN_OPENING_TITLE_FLAGS below). Only LEVEL_DROP_TITLE words drop a
// posting from its title alone.
export const NOT_AN_OPENING = /\b(expressions? of interest|future positions?|potential positions?)\b/i;
// Title words that make a posting "Check", with the note shown in Notes.
export const NOT_AN_OPENING_TITLE_FLAGS: Rule[] = [
  { label: "talent pool, read in full", pattern: /\btalent (pools?|community|communities)\b/i },
  {
    label: "general application, read in full",
    pattern:
      /\b(general|open|speculative|unsolicited|spontaneous) applications?\b|\bspontan\p{L}*[- ]?bewerbung|\binitiativbewerbung|\bfound no open roles?\b|\bdon['’]?t see (what|the role|a role|a job) you['’]?re looking for\b/iu,
  },
  { label: "possibly not a current opening, read in full", pattern: NOT_AN_OPENING },
];

// Title words that hint at a level but don't settle it ("Software Engineer
// II", "Experienced Developer"). Never a drop: the posting is kept as "Check"
// with "unclear level word in title" unless the years already decide.
export const UNCLEAR_LEVEL_TITLE = /\b(mid[- ]?level|mid|intermediate|experienced)\b|\bII\b/i;

// ---------------------------------------------------------------------------
// 7. REVIEW FLAGS: kept, but marked "Check" with a reason. Checked against the
// DESCRIPTION (and title where said). Mentions marked as preferred / nice to
// have (PREFERRED_WORDS, same sentence or under a "Nice to have:" heading)
// don't count.
// ---------------------------------------------------------------------------

// Required languages other than English and Albanian -> "requires <language>".
// The language name must be capitalised in the text, so "a strong eye for
// polish" is not Polish.
const LANGUAGES =
  "German|French|Spanish|Italian|Dutch|Polish|Portuguese|Swedish|Danish|Norwegian|Finnish|Icelandic|Czech|Slovak|" +
  "Slovenian|Hungarian|Romanian|Bulgarian|Greek|Turkish|Hebrew|Arabic|Russian|Ukrainian|Serbian|Croatian|Bosnian|" +
  "Macedonian|Estonian|Latvian|Lithuanian|Japanese|Korean|Chinese|Mandarin|Cantonese|Hindi|Vietnamese|Thai|" +
  "Indonesian|Malay|Tagalog|Filipino";
// "fluent in English and German": English/Albanian may come first.
const ALSO_OK = String.raw`(?:(?:english|albanian)\s*(?:,|\/|and|&|as well as|plus)\s*)?`;
export const REQUIRED_LANGUAGE: RegExp[] = [
  // "fluent German", "fluency in Dutch", "native Polish speaker", "business-fluent
  // French", "excellent command of Spanish", "fluent in English and German",
  // "bilingual English/Spanish".
  new RegExp(
    String.raw`(?<!\breact\s|\bcloud[- ])\b(?:fluen(?:t|cy)|native|proficien(?:t|cy)|business[- ](?:fluent|level|proficient)|excellent|strong|advanced|bilingual)\s+` +
      String.raw`(?:(?:command|knowledge|skills?)\s+(?:of|in)\s+)?(?:in\s+)?(?:both\s+)?${ALSO_OK}(?<lang>${LANGUAGES})\b`,
    "gi",
  ),
  // "German (fluent)", "German: C1", "German is required", "German language
  // skills are a must", "Polish and English fluency", "German speaker".
  new RegExp(
    String.raw`\b(?<lang>${LANGUAGES})\s*(?:\(\s*|:\s*)?(?:and\s+english\s+)?` +
      String.raw`(?:(?:language\s+)?(?:skills\s+)?(?:fluency|fluent|native|mother tongue|speaker|proficiency|C1|C2|B2)\b|` +
      String.raw`(?:language\s+)?(?:skills\s+)?(?:is|are)\s+(?:required|a must|mandatory|essential)\b)`,
    "gi",
  ),
  // "must speak German", "ability to speak and write French fluently".
  new RegExp(
    String.raw`\b(?:must|need to|required to|able to|ability to)\s+(?:speak|write|communicate)(?:\s+and\s+(?:write|speak))?\s+` +
      String.raw`(?:fluently\s+)?(?:in\s+)?${ALSO_OK}(?<lang>${LANGUAGES})\b`,
    "gi",
  ),
];
// German-language postings (mostly Arbeitnow): "sehr gute Deutschkenntnisse",
// "fließend Deutsch", "Deutsch auf C1-Niveau", "verhandlungssicheres Deutsch".
export const REQUIRED_GERMAN_IN_GERMAN =
  /(?<!\p{L})(?:\p{L}*deutschkenntnisse|deutsch(?:\s*\(|\s*:|\s+auf)?\s*(?:c1|c2|b2|muttersprach\p{L}*|fließend|verhandlungssicher)|(?:fließend\p{L}*|verhandlungssicher\p{L}*|sehr gut\p{L}*|exzellent\p{L}*)\s+deutsch\p{L}*)/giu;
// Spanish-language postings: "español fluido", "dominio del español", "nivel
// nativo de español", "fluidez en español", "español (C1)".
export const REQUIRED_SPANISH_IN_SPANISH =
  /(?<!\p{L})(?:(?:español|castellano)\s*(?:\(\s*|:\s*)?(?:fluido|nativo|avanzado|c1|c2|b2)|(?:dominio|fluidez|manejo)\s+(?:avanzado\s+|fluido\s+)?(?:del?\s+|en\s+)?(?:idioma\s+)?(?:español|castellano)|nivel\s+(?:nativo|avanzado|alto|fluido)\s+(?:de\s+|en\s+)?(?:español|castellano))(?!\p{L})/giu;

// A posting written mostly in another language: I'd need that language at
// work even if the text never says so. Common short words per language; the
// language with the most hits wins. Flagged "requires <language>" when it is
// not English, beats English, and the text has at least
// MAIN_LANGUAGE_MIN_WORDS words (short blurbs are too noisy to judge).
export const MAIN_LANGUAGE_MIN_WORDS = 40;
export const LANGUAGE_WORDS: Record<string, string[]> = {
  English: ["the", "and", "of", "to", "in", "you", "we", "with", "for", "is", "are", "our", "will", "your", "on", "be", "as", "this", "that", "have"],
  Spanish: ["el", "los", "las", "del", "y", "que", "para", "por", "es", "nuestro", "nuestra", "tu", "sus", "como", "más", "también", "experiencia", "buscamos", "equipo", "trabajo"],
  Portuguese: ["os", "do", "da", "dos", "das", "com", "não", "você", "nossa", "nosso", "são", "em", "ao", "experiência", "também", "mais", "equipe", "trabalho"],
  Italian: ["il", "gli", "della", "delle", "dei", "che", "per", "sono", "nel", "nella", "è", "esperienza", "anche", "più", "lavoro"],
  French: ["le", "les", "des", "et", "est", "pour", "avec", "nous", "vous", "une", "dans", "sur", "du", "au", "expérience", "aussi", "équipe"],
  German: ["der", "die", "das", "und", "mit", "für", "wir", "sie", "ist", "ein", "eine", "zu", "von", "auf", "bei", "ihre", "nicht", "auch", "erfahrung"],
  Dutch: ["het", "een", "van", "voor", "met", "zijn", "wij", "je", "jouw", "niet", "ook", "ervaring", "bij", "naar"],
};

// A language named in the TITLE: "Developer with French", "Customer Engineer
// (Arabic speaking)", "German-speaking Account Manager".
export const LANGUAGE_IN_TITLE = new RegExp(
  String.raw`\b(?<lang>${LANGUAGES})[- ](?:speaking|speaker)\b|\bwith (?:fluent )?(?<lang2>${LANGUAGES})\b`,
  "g",
);
// A sentence that says the mention is required is never optional, whatever
// heading it sits under ("Fluent / near-native French is required.").
export const SAYS_REQUIRED = /\b(required|mandatory|must|essential)\b/i;
// Extra "nice to have" words for languages ("German is an advantage", "Deutsch
// von Vorteil"), on top of PREFERRED_WORDS.
export const LANGUAGE_OPTIONAL = /\b(advantage|advantageous|beneficial|helpful|optional|von vorteil|wünschenswert)\b/i;

// Python-heavy: strong Python is the main requirement and TypeScript/Node is
// missing or only a plus -> "Python-heavy". Any of these (not marked
// preferred), or "Python" in the title, counts as strong Python.
const NUM = String.raw`\d{1,2}(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten`;
export const PYTHON_STRONG: RegExp[] = [
  /\bstrong\s+(?:[\w-]+\s+){0,3}?python\b/gi, // "strong Python", "strong experience with Python"
  /\bpython\s+(?:expert(?:ise)?|guru|specialist|engineer|developer)\b/gi,
  /\b(?:expert(?:ise)?|mastery|deep (?:knowledge|expertise|experience)|advanced|expert[- ]level|proficien(?:t|cy))\s+(?:(?:in|with|of)\s+)?python\b/gi,
  new RegExp(String.raw`\b(?:${NUM})\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:[\w-]+\s+){0,3}?python\b`, "gi"), // "3 years of Python"
  /\b(?:fastapi|django|flask)\b/gi, // Python web framework as the stack
];
export const PYTHON_TITLE = /\bpython\b/i;
// TypeScript/Node in the posting, required (not marked preferred).
export const TS_OR_NODE = /\b(?:typescript|nest\.?js)\b|(?<![-\w])node(?:\.?js)?\b/gi;

// Stale posting: a launch, deadline or start date in an earlier year ->
// "possibly an old repost". Only forward-looking words: "launched in 2019"
// (company history) doesn't count, "launching in April 2025" does.
export const STALE_DATE = new RegExp(
  String.raw`\b(?:launch(?:es|ing)\b|launch date|(?:will|to|plan(?:ning)? to|expect(?:ing)? to|aim(?:ing)? to)\s+launch\b|deadline|apply by|applications?\s+(?:close|closes|are due|due)\b|` +
    String.raw`closing date|start(?:ing)? date|start(?:s|ing)?\s+(?:in|on|from|by)\b|go[- ]live|kick[- ]?off)` +
    String.raw`[^.\n]{0,40}?\b(?<year>20\d\d)\b`,
  "gi",
);
