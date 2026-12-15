# job-scout

Pulls remote job postings from public JSON APIs, filters them for my profile
(Kosovo-based, junior, TypeScript/React/Node), and writes a CSV whose columns
match the "Applications" tab of my Google Sheet tracker. The tool never touches
the sheet: I review the CSV and add rows myself.

## Run

```sh
npm install          # once (only installs TypeScript for type checking)
npm start            # uses API responses cached in cache/ for up to 1 hour
npm run refresh      # ignore the cache and fetch again
npm start -- --max-age 14   # job-site postings up to 14 days old (default 30)
npm start -- --check-boards resend n8n   # which board slugs return jobs (no search)
npm start -- --skip-open-check           # don't request each kept posting's URL
npm test             # unit tests
npm run typecheck    # tsc --noEmit
npm run samples      # save one raw response per source into samples/ (git-ignored)
```

Needs Node 24+ (runs `.ts` files directly, no build step).

### Your own settings

- **Contact**: every API request sends a User-Agent with a contact. Set
  `JOB_SCOUT_CONTACT` to your own email or URL
  (`JOB_SCOUT_CONTACT=you@example.com npm start`); without it the contact is
  this project's GitHub URL.
- **Excluded companies**: copy `config.local.example.json` to
  `config.local.json` (git-ignored) and list companies whose postings should
  always be dropped. Any case, whole words: "Example Corp" also drops
  "Example Corp Ltd". They are listed in the dropped file as "excluded
  company". Without the file nothing is excluded.

Tests use small made-up responses in `test/fixtures/`, never `samples/`.

`--max-age <days>` (or `--max-age=<days>`) changes the job-site age limit for
one run; without it the limit is `maxAgeDays` in `src/config.ts` (30). Company
boards keep their own 90-day limit. The value must be a whole number, 1 or more:
anything else (`abc`, `-3`, no number) stops with an error before fetching. It
can be combined with `--refresh`: `npm run refresh -- --max-age 7`.

`--check-boards [slug ...]` tries each slug on Greenhouse, Lever and Ashby and
prints, per slug, which platform has a board and how many jobs (and remote
jobs) it lists, then a ready-to-paste list per platform for
`config.companies`. Without slugs it checks the ones already in the config. It
doesn't run the search, isn't cached, and keeps calls to one host 1 second
apart. A slug that returns jobs can still be a different company (Greenhouse
`remote` is General Assembly), so look at one posting before adding it.

## Output

Every run writes its own three files, named by the local date and time the
run started (`jobs-2026-12-07_1903.csv`), so a run never overwrites another
run's files: not a second run on the same day, and not a run that goes past
midnight. If the name is already taken (two runs in the same minute) the later
run gets `-2`, `-3`, ... (`jobs-2026-12-07_1903-2.csv`). Older files named by
date only (`review-2026-12-04.md`) are still read by the seen filter.

- `output/jobs-YYYY-MM-DD_HHMM.csv`: tracker columns with a header row, best matches
  first. Notes says why each job was kept and how many days ago it was posted.
  Tracker column Q (Furthest stage) is left empty. One extra last column,
  "Open", holds the still-open check (see below).
- `output/review-YYYY-MM-DD_HHMM.md`: the same jobs as a readable table for
  reviewing: company, role, source, verdict (Eligible / Check), every reason
  and note (the location reason, then each review flag in bold with its
  evidence), level, posted date, and link. Long evidence such as Himalayas'
  country lists is cut at 120 characters. The last column is "Open", and
  closed / unknown postings are listed again in their own sections at the end.
- `output/dropped-YYYY-MM-DD_HHMM.md`: every posting the filters removed. At the
  top: fetched, kept, dropped, skipped as seen, and a count per drop reason
  (and seen per source). Then one line per dropped posting, grouped by step
  and reason: title · company · source · location · evidence (e.g. "title:
  Senior", "required years: 5") · URL. Every filter step removes postings only
  through `DropLog.drop()` in `src/pipeline.ts`, so fetched = kept + dropped +
  seen always holds. Seen postings get only counts, not a line each.

### Still-open check

After filtering, each new posting's URL is requested once (10 s timeout, 5 at
a time, requests to one host 1 s apart, a normal browser User-Agent; settings
in `config.openCheck`). Nothing is dropped:

- **open**: 2xx and no closed phrase in the page text
- **closed**: 404 / 410, or the page says one of `config.openCheck.closedPhrases`
  ("no longer accepting applications", "position has been filled", ...)
- **unknown**: timeout or network error, 403 / 429 / other status, a redirect
  to a generic careers page, or a JS-only page with no readable text

`--skip-open-check` turns it off (Open says "not checked").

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

## Pipeline

1. **Fetch** each source (`src/sources/*.ts`), normalise to one `Job` type.
2. **Dedupe** by URL, then by company + title (company boards win).
3. **Age**: drop job-site postings older than 30 days (or `--max-age`),
   company-board postings (Greenhouse, Lever, Ashby) older than 90 days.
4. **Real opening**: drop postings whose DESCRIPTION says "Expression of
   Interest", "Future Position" or "potential position". In the TITLE these,
   "Talent Pool" / "Talent Community" and "General / Open Application" don't
   drop: the posting is kept as **Check** with a note ("talent pool, read in
   full"). The only title-alone level drop is the always-drop words in step 6.
5. **Eligibility**: Eligible / Check / Not eligible, from location (+ title region; description only downgrades).
   Hybrid and on-site postings are kept only when the location is in Kosovo
   (Kosovo/Kosova or a Kosovo city such as Prishtina/Pristina/Prishtinë,
   Prizren, Peja, Gjakova, Mitrovica, Ferizaj, Gjilan): "Pristina (On-site)"
   and "Hybrid - Prishtina, Kosovo" are Eligible, "Hybrid - Berlin" is dropped.
   Anywhere else a posting must be remote and open to Kosovo, as before.
6. **Level**: title (senior, experienced, lead, staff…) → "N+ years of experience"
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
7. **Role**: keep only titles in `ROLE_INCLUDE` (full stack, frontend, backend,
   product/software/AI engineer, developer relations…) and not in `ROLE_EXCLUDE`
   (security, design, support, QA…). Second chance: an "Engineer"/"Developer"
   title whose description has 2+ core stack keywords is kept as **Check**.
8. **Stack**: needs at least one core skill (TypeScript, React, Next.js, Node, PostgreSQL).
9. **Employment**: drop part-time and internships, except intern-titled
   postings that passed the Level step (working student/trainee still drop).
10. **Same role, 2nd region**: keep one row per company + title (one board can
    post the same role for several regions).
11. **Review flags**: nothing is dropped here. Any of these makes a kept
    posting **Check**, and each one shows in the review file with its evidence:
    - "stretch: asks N years" and "no level or years stated" (step 6).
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

## Sources

| Source | What we fetch | Terms we follow |
| --- | --- | --- |
| Greenhouse, Lever, Ashby | each board in `config.companies` | public board APIs |
| Himalayas | 10 searches (`himalayasQueries`), `country=XK`, paged up to 100 jobs each (5 pages of 20) | free, no key; credit + link back |
| Remotive | 4 searches | max ~4 calls a day; credit + link back |
| Remote OK | one call | credit + link back |
| Arbeitnow | one call | free public API; link back |
| Jobicy | `industry=engineering`, last 7 days, up to 3 pages of 100 | free, no key; credit Jobicy and keep its link; at most one pass an hour, so kept an hour even with `--refresh` |
| Working Nomads | one call to the "API" link in their site footer (~40 latest jobs) | no key; their terms only forbid commercial use and competing services |

Checked and not added: We Work Remotely. Its RSS feeds load, but its terms
page refuses automated clients (HTTP 403), so the terms could not be checked.

On HTTP 429 a request waits for the server's Retry-After (10 seconds when it
sends none, never more than 60) and retries once; a second 429 fails only
that source.

## API etiquette

Every request sends a User-Agent naming this tool and a contact (`JOB_SCOUT_CONTACT`). Responses are cached for an
hour, and calls to the same host are at least 1 second apart. Remotive runs one
search per term in `remotiveSearches` and asks for max ~4 calls a day, so its
responses are kept for 24 hours even with `--refresh`. Remotive,
Remote OK, Himalayas, Jobicy and Working Nomads ask to be credited with a link
back: the Job link is always their URL, and Notes says "via <source>".
