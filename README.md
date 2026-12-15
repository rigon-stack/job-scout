# job-scout

job-scout collects remote software job postings from public job APIs and
company job boards, filters out the ones I can't or shouldn't apply to, and
writes the rest to a CSV and a review file. Many "remote" postings are only
open to people in certain countries, and the title often doesn't say how much
experience is required, so reading them all by hand takes a long time. I
built it for my own remote job search from Kosovo. It never applies anywhere:
I read the review file and decide myself.

## Example run

The run on 14 Dec 2026:

- **2380** postings fetched from 9 sources
- **2302** dropped by the filters, each listed with its reason in the dropped
  file. The biggest reasons were duplicates (447 by URL, 27 by company +
  title), restricted to the US (327), on-site (282), "Senior" in the title
  (172) and asking for 3+ years (127).
- **63** skipped because they were already in an earlier review file
- **15** new postings kept: 4 Eligible, 11 Check

2380 = 15 + 2302 + 63: every fetched posting is accounted for.

## How it works

Each step is one function in `src/pipeline.ts`. The full rules are in
[docs/filter-rules.md](docs/filter-rules.md).

1. **Fetch**: call every source and turn each posting into one `Job` type.
2. **Dedupe**: drop repeats by URL, then the same company + title from another source (company boards win).
3. **Age**: drop job-site postings older than 30 days, company-board postings older than 90.
4. **Real opening**: drop postings whose description says they aren't a current opening ("future position", "expression of interest"); talent pools and general applications in the title are kept as Check.
5. **Excluded company**: drop companies listed in your local config.
6. **Eligibility**: drop postings I can't take from Kosovo: remote ones limited to other countries, on-site or hybrid ones elsewhere. Unclear ones (EU only, region not stated) are kept as Check.
7. **Level**: drop postings that require 3+ years or have a senior word in the title (Senior, Lead, Manager, …), and internships that are unpaid or only for current students.
8. **Role**: drop titles that are excluded (security, design, support, QA, …) or not in my lane list. Titles just outside it (solutions engineer, developer advocate, …), general applications, and Engineer/Developer titles with 2+ core skills in the description are kept as Check.
9. **Stack**: mark postings with none of my core skills (TypeScript, React, Next.js, Node, PostgreSQL) as Check with "no core stack listed".
10. **Employment**: drop part-time, working student and trainee roles.
11. **Same role, 2nd region**: keep one row per company + title.
12. **Review flags**: any note from the earlier steps or a review flag (stretch years, no level stated, required language, Python-heavy, old repost, …) makes the posting **Check**. Nothing is dropped here.

Then postings already in an earlier review file are skipped as seen, and
each new posting's URL is requested once to see whether it is still open.

## Quick start

Needs Node 24+ (it runs the `.ts` files directly, no build step).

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

### Output

Every run writes three files into `output/`, named by the local date and time
the run started (`jobs-2026-12-07_1903.csv`), so a run never overwrites
another run's files. If the name is already taken (two runs in the same
minute) the later run gets `-2`, `-3`, ... Older files named by date only
(`review-2026-12-04.md`) are still read by the seen filter.

- `jobs-YYYY-MM-DD_HHMM.csv`: the columns of my application tracker
  spreadsheet, with a header row, best matches first. Notes says why each job
  was kept, how many days ago it was posted, and "via <source>". One extra
  last column, "Open", holds the still-open check.
- `review-YYYY-MM-DD_HHMM.md`: the same jobs as a readable table: company,
  role, source, verdict (Eligible / Check), every reason and note (the
  location reason, then each review flag in bold with its evidence), level,
  posted date, link and Open. Long evidence such as Himalayas' country lists
  is cut at 120 characters. Closed and unknown postings are listed again in
  their own sections at the end.
- `dropped-YYYY-MM-DD_HHMM.md`: every posting the filters removed. At the
  top: fetched, kept, dropped, skipped as seen, a count per drop reason, and
  seen per source. Then one line per dropped posting, grouped by step and
  reason: title · company · source · location · evidence (e.g. "title:
  Senior", "required years: 5") · URL. Seen postings get only counts.

## Your own settings

- **Contact**: API requests send a User-Agent with a contact. Set
  `JOB_SCOUT_CONTACT` to your own email or URL
  (`JOB_SCOUT_CONTACT=you@example.com npm start`); without it the contact is
  this project's GitHub URL.
- **Excluded companies**: copy `config.local.example.json` to
  `config.local.json` (git-ignored) and list companies whose postings should
  always be dropped. Any case, whole words: "Example Corp" also drops
  "Example Corp Ltd". They are listed in the dropped file as "excluded
  company". Without the file nothing is excluded.
- **Company boards, searches, thresholds**: `src/config.ts`. Keywords,
  regions and level words: `src/rules.ts`. The table at the end of
  [docs/filter-rules.md](docs/filter-rules.md) says what to edit for each.

## Sources

| Source | What we fetch | Terms we follow |
| --- | --- | --- |
| Greenhouse, Lever, Ashby | each board in `config.companies` | public board APIs |
| Himalayas | 10 searches (`himalayasQueries`), `country=XK`, paged up to 100 jobs each (5 pages of 20) | free, no key; credit + link back |
| Remotive | 4 searches | max ~4 calls a day; credit + link back |
| Remote OK | one call | credit + link back |
| Arbeitnow | one call | free public API; link back |
| Jobicy | `industry=engineering`, last 7 days, up to 3 pages of 100 | free, no key; credit Jobicy and keep its link; at most one pass an hour |
| Working Nomads | one call to the "API" link in their site footer (~40 latest jobs) | no key; their terms only forbid commercial use and competing services |

Checked and not added: We Work Remotely. Its RSS feeds load, but its terms
page refuses automated clients (HTTP 403), so the terms could not be checked.

Remotive, Remote OK, Himalayas, Jobicy and Working Nomads ask to be credited
with a link back: the Job link is always their URL, and Notes says
"via <source>". A source that fails is reported in the run's output and
skipped; the other sources still run.

## Design decisions

**No silent drops.** Every filter step removes postings only through
`DropLog.drop()` in `src/pipeline.ts`, and every removed posting is written to
the dropped file with its step, reason and evidence. Fetched = kept + dropped
+ seen always holds, so a filter that is too strict shows up in the dropped
file instead of quietly hiding jobs. When a rule is unsure, the posting is
kept as **Check** with a note rather than dropped.

**Years decide, not titles.** Most titles don't say the level: a plain
"Software Engineer" can be junior or senior. So the Level step reads the
years a posting requires: under 3 is kept, 3 or more is dropped, and 1.5 or
more is kept as **Check** with "stretch: asks N years". Only required years count, not
preferred ones, and years about the company ("25 years of experience in
clinical development") don't count. Only clearly senior title words (Senior,
Sr, Lead, Staff, Principal, Head, Manager, Director) drop a posting on their
own. A source's own seniority label never does.

**Caching and rate limits.** API responses are cached in `cache/` for an
hour, so repeated runs don't call the APIs again. Requests to the same host
are at least 1 second apart. On HTTP 429 a request waits for the server's
Retry-After (10 seconds when it sends none, never more than 60) and retries
once; a second 429 fails only that source. Remotive asks for max ~4 calls a
day, so its 4 searches are kept for 24 hours even with `--refresh`; Jobicy
responses are kept for an hour even with `--refresh`.

API requests send a User-Agent that names this tool and a contact
(`job-scout-cli/0.1 (personal job search; <JOB_SCOUT_CONTACT>)`). The
still-open check is different: it loads each new posting's page with a normal
browser User-Agent, because some job pages refuse unknown clients. It makes
one request per new posting (15 on 14 Dec), with a 10 s timeout, 5 at a time
and requests to one host 1 s apart (`config.openCheck`). It never drops
anything:

- **open**: 2xx and no closed phrase in the page text
- **closed**: 404 / 410, or the page says one of `config.openCheck.closedPhrases`
  ("no longer accepting applications", "position has been filled", ...)
- **unknown**: timeout or network error, 403 / 429 / other status, a redirect
  to a generic careers page, or a JS-only page with no readable text

`--skip-open-check` turns it off (Open says "not checked").

**Tests.** `npm test` runs 231 tests with Node's built-in test runner. Many
filter tests use phrases copied from real postings; the source tests use small
made-up API responses in `test/fixtures/`. The tests make no
network calls: HTTP is stubbed, and file tests use temporary folders.
