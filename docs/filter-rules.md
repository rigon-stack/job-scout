# Filter rules

Every rule job-scout applies, in the order it applies them. The README has a
one-line summary of each step. Keywords and patterns live in `src/rules.ts`,
numbers in `src/config.ts`, the steps themselves in `src/pipeline.ts`.

Every step removes postings only through `DropLog.drop()` in
`src/pipeline.ts`, so each removed posting is in the dropped file with its
step, reason and evidence.

## Steps

1. **Fetch** each source (`src/sources/*.ts`), normalise to one `Job` type.
2. **Dedupe** by URL, then by company + title (company boards win).
3. **Age**: drop job-site postings older than 30 days (or `--max-age`),
   company-board postings (Greenhouse, Lever, Ashby) older than 90 days.
4. **Real opening**: drop postings whose DESCRIPTION says "Expression of
   Interest", "Future Position" or "potential position". In the TITLE these,
   "Talent Pool" / "Talent Community" and "General / Open Application" don't
   drop: the posting is kept as **Check** with a note ("talent pool, read in
   full"). The only title-alone level drop is the always-drop words in step 7.
5. **Excluded company**: drop postings whose company is in `excludedCompanies`
   (from `config.local.json`, empty without it). Any case, punctuation
   ignored, whole words: "Example Corp" also drops "Example Corp Ltd", not
   "Example Corporation". The reason is "excluded company".
6. **Eligibility**: Eligible / Check / Not eligible, from location (+ title region; description only downgrades).
   Hybrid and on-site postings are kept only when the location is in Kosovo
   (Kosovo/Kosova or a Kosovo city such as Prishtina/Pristina/Prishtinë,
   Prizren, Peja, Gjakova, Mitrovica, Ferizaj, Gjilan): "Pristina (On-site)"
   and "Hybrid - Prishtina, Kosovo" are Eligible, "Hybrid - Berlin" is dropped.
   Anywhere else a posting must be remote and open to Kosovo, as before.
7. **Level**: title (senior, experienced, lead, staff…) → "N+ years of experience"
   (4+ = Senior) → source seniority; the column reads years the same way as the
   filter (required years only; preferred 1 or less reads as Junior). The Level
   filter: the years asked decide, not the title. It keeps a posting asking for
   under 3 years and drops one asking for 3 or more (`levelDropFromYears` in
   `src/config.ts`). Kept postings asking 1.5 years or more
   (`levelStretchFromYears`) are marked **Check** with "stretch: asks N
   years" ("1.5 years", "18 months", "2+ years"). Only REQUIRED years count: years marked "preferred", "preferably",
   "nice to have", "a plus", "bonus" or "ideally" (in the same sentence, right
   after the years as in "2+ years experience (preferred)", or under a heading
   like "Preferred Qualifications") never drop a posting. A bullet line such as
   "- Ideally a CS degree" is not a heading unless it ends with ":". Any
   "N years" counts, with or without "+" or the word "experience" ("Minimum 2
   years of …", "2 years working with React", "At least two years", "Minimum
   of three (3) years", "3-plus years", "2 or more years"); numbers can be
   words (one to ten) or decimals, and months count when they're about
   experience ("24 months of experience", "12+ months in a closing role").
   "10+ years" counts when it's about the candidate ("10+ years of
   experience"), not when it's about the company ("10+ years in business",
   "for over 10 years we have…"). Time phrases ("5 years ago", "over the past
   3 years", "within 2 years"), contract lengths ("a commitment of at least
   1 year"), caps ("less than 5 years", "up to 2 years") and leave ("6 months
   of paid parental leave") don't count.
   With several required counts the highest counts; in a range the lower number
   counts ("1-3 years" = 1; "2-4 years" = 2: kept, "stretch: asks 2 years").
   Senior, Sr, Lead, Staff, Principal, Head, Manager and Director titles
   always drop. A source's own Senior, Manager, Director, Executive or Lead
   label never drops on its own: the posting is kept as **Check** with
   "source label says <label>, title and years don't; read in full". A
   "Founding" title is decided by the years like any other.
   Internships (an Intern/Internship title or label) skip the years rule: they drop when only current students can apply ("currently
   enrolled", "graduating in 2027" or later…) or when unpaid ("unpaid", "for
   credit only"…), and are kept otherwise with Level "Internship", or
   "Internship, pay not stated" when no pay is mentioned. A
   "Mid-level"/"Intermediate" title or Himalayas "Mid-level" label alone
   doesn't drop: the years decide.
   No required years never drops a posting. A Junior, Jr, Entry-level,
   Graduate, New Grad or Associate title, a Himalayas Entry-level or Junior
   label, or a lowest preferred count of about 1 year or less is a clear level.
   Otherwise the posting is kept as **Check** with "no level or years stated"
   ("mid-level, no years stated" for a Mid-level title or label, "only
   preferred years stated (N+)" when only preferred years above 1 are given).
8. **Role**: keep only titles in `ROLE_INCLUDE` (full stack, frontend, backend,
   product/software/AI engineer, developer relations…) and not in `ROLE_EXCLUDE`
   (security, design, support, QA…). Second chance: an "Engineer"/"Developer"
   title whose description has 2+ core stack keywords is kept as **Check**.
9. **Stack**: needs at least one core skill (TypeScript, React, Next.js, Node, PostgreSQL).
   Titles in my lane (`ROLE_INCLUDE`) and postings with a Role-step Check note
   (general application, title outside my usual lane) skip this rule: with no
   core skill they stay, with the note "no core stack listed". Postings kept
   by the Role step's second chance already have 2+ core keywords. So in
   practice this step drops nothing that reaches it.
10. **Employment**: drop part-time and internships, except intern-titled
   postings that passed the Level step (working student/trainee still drop).
11. **Same role, 2nd region**: keep one row per company + title (one board can
    post the same role for several regions).
12. **Review flags**: nothing is dropped here. Any of these makes a kept
    posting **Check**, and each one shows in the review file with its evidence:
    - "stretch: asks N years" and "no level or years stated" (step 7).
    - "talent pool / general application / possibly not a current opening,
      read in full" (step 4) and "unclear level word in title: Experienced,
      read in full" (unclear level words never drop a posting).
    - "requires <language>": the description REQUIRES fluency in a language
      other than English or Albanian ("fluent German required", "native
      Polish", "German (C1)", "must speak Spanish", "sehr gute
      Deutschkenntnisse"), or the title names one ("… with French",
      "(Arabic speaking)"). Not flagged when marked nice to have / a plus /
      an advantage / von Vorteil in the same clause, or under a "Nice to
      have" heading. A sentence that says "required" or "must" always counts.
    - "Python-heavy": strong Python is the main requirement ("strong Python",
      "Python expert", "N years of Python", FastAPI/Django/Flask as the
      stack, or Python in the title) and TypeScript/Node is missing or only a
      plus.
    - "possibly an old repost": a launch, deadline or start date in an
      earlier year ("launching in April 2025", "Application deadline: March
      2025", "Start date: January 2024"). Past events ("launched in 2019")
      don't count.

After the filters, postings already listed in an earlier review file are
skipped as seen (same link, or same company + role after normalizing case,
punctuation, "remote", "(m/f/d)"-style tags and Inc/GmbH/Ltd/LLC). The new
ones get the still-open check (see the README).

## Where to change things

| I want to…                                   | Edit                         |
| -------------------------------------------- | ---------------------------- |
| add/remove companies                         | `src/config.ts` → `companies` (test slugs with `--check-boards`) |
| always drop a company                        | `config.local.json` → `excludedCompanies` |
| change Himalayas searches, max age, cache    | `src/config.ts` (or `--max-age` for one run) |
| change the years threshold / stretch note    | `src/config.ts` → `levelDropFromYears`, `levelStretchFromYears` |
| change languages, Python-heavy, old-repost words | `src/rules.ts` section 7 |
| change keywords, regions, level words        | `src/rules.ts`               |
| make AI/LLM count as a core skill            | move it into `CORE_STACK` in `src/rules.ts` |
