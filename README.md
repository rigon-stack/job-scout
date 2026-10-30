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
npm test             # unit tests
npm run typecheck    # tsc --noEmit
npm run samples      # re-save one raw response per source into samples/
```

Needs Node 24+ (runs `.ts` files directly, no build step).

`--max-age <days>` (or `--max-age=<days>`) changes the job-site age limit for
one run; without it the limit is `maxAgeDays` in `src/config.ts` (30). Company
boards keep their own 90-day limit. The value must be a whole number, 1 or more:
anything else (`abc`, `-3`, no number) stops with an error before fetching. It
can be combined with `--refresh`: `npm run refresh -- --max-age 7`.

## Output

- `output/jobs-YYYY-MM-DD.csv`: tracker columns with a header row, best matches
  first. Notes says why each job was kept and how many days ago it was posted.
  Tracker column Q (Furthest stage) is left empty.
- `output/review-YYYY-MM-DD.md`: the same jobs as a readable table (company,
  role, source, verdict and reason, posted date, link) for reviewing.

## Where to change things

| I want to…                                   | Edit                         |
| -------------------------------------------- | ---------------------------- |
| add/remove companies                         | `src/config.ts` → `companies`|
| change Himalayas searches, max age, cache    | `src/config.ts` (or `--max-age` for one run) |
| change keywords, regions, level words        | `src/rules.ts`               |
| make AI/LLM count as a core skill            | move it into `CORE_STACK` in `src/rules.ts` |

## Pipeline

1. **Fetch** each source (`src/sources/*.ts`), normalise to one `Job` type.
2. **Dedupe** by URL, then by company + title (company boards win).
3. **Age**: drop job-site postings older than 30 days (or `--max-age`),
   company-board postings (Greenhouse, Lever, Ashby) older than 90 days.
4. **Real opening**: drop talent pools: "Talent Pool" / "Talent Community" in the title;
   "Expression of Interest", "Future Position", "potential position" in title or description.
5. **Eligibility**: Eligible / Check / Not eligible, from location (+ title region; description only downgrades).
6. **Level**: title (senior, experienced, lead, staff…) → "N+ years of experience"
   (4+ = Senior) → source seniority; the column reads years the same way as the
   filter (required years only; preferred 1 or less reads as Junior). The Level
   filter: the years asked decide, not the title. It keeps a posting asking for
   under 2 years ("1 year", "1.5 years", "18 months") and drops one asking for
   2 or more. Only REQUIRED years count: years marked "preferred", "preferably",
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
   counts ("1-3 years" = 1). Senior, Lead, Staff, Principal, Head, Manager and
   Founding titles and Himalayas Senior, Manager, Director, Executive and Lead
   labels always drop. Internships (an Intern/Internship title or label) skip
   the years rule: they drop when only current students can apply ("currently
   enrolled", "graduating in 2027" or later…) or when unpaid ("unpaid", "for
   credit only"…), and are kept otherwise with Level "Internship", or
   "Internship, pay not stated" when no pay is mentioned. A
   "Mid-level"/"Intermediate" title or Himalayas "Mid-level" label alone
   doesn't drop: the years decide. With no
   required years, a posting is kept only for a Junior, Jr, Entry-level,
   Graduate, New Grad or Associate title, a Himalayas Entry-level or Junior
   label, or a lowest preferred count of about 1 year or less.
7. **Role**: keep only titles in `ROLE_INCLUDE` (full stack, frontend, backend,
   product/software/AI engineer, developer relations…) and not in `ROLE_EXCLUDE`
   (security, design, support, QA…). Second chance: an "Engineer"/"Developer"
   title whose description has 2+ core stack keywords is kept as **Check**.
8. **Stack**: needs at least one core skill (TypeScript, React, Next.js, Node, PostgreSQL).
9. **Employment**: drop part-time and internships, except intern-titled
   postings that passed the Level step (working student/trainee still drop).
10. **Same role, 2nd region**: keep one row per company + title (one board can
    post the same role for several regions).

## API etiquette

Every request sends a User-Agent naming this tool. Responses are cached for an
hour, and calls to the same host are at least 1 second apart. Remotive runs one
search per term in `remotiveSearches` and asks for max ~4 calls a day, so its
responses are kept for 24 hours even with `--refresh`. Remotive,
Remote OK and Himalayas require crediting them and linking back: the Job link
is always their URL, and Notes says "via <source>".
