# job-scout — next steps

_Snapshot: Dec 16, 2026 · `main` @ `6fef26a`, clean tree, public repo `rigon-stack/job-scout`_

## Where it is now (verified)

- **Typecheck:** clean (`npm run typecheck`)
- **Tests:** 231 passing, 0 failing (`npm test`, Node's built-in runner, ~1.9 s, no network calls)
- **Run:** `npm start` / `npm run refresh` / `npm run samples`, Node 24+ runs the `.ts` files directly (no build step)
- **Sources (9):** Greenhouse, Lever, Ashby (company boards), Himalayas, Remotive, Remote OK, Arbeitnow, Jobicy, Working Nomads
- **Output:** timestamped `jobs-*.csv`, `review-*.md`, `dropped-*.md` in `output/` (git-ignored)
- **Average run (14 Dec 2026):** 2380 fetched → 15 kept (4 Eligible, 11 Check), 2302 dropped with reasons, 63 seen
- **Not in the repo yet:** CI workflow (`.github/` does not exist), scheduler, digest, application tracker

### What is already strong

- **No silent drops:** `fetched = kept + dropped + seen` holds every run; every removed posting is logged with step, reason, and evidence. Unsure → **Check**, never dropped.
- **Years decide, not titles:** required years only (company-years excluded), senior title words as a separate rule.
- **Polite fetching:** per-host 1 s spacing, `Retry-After` handling with one retry, 1 h cache, Remotive's 4 calls/day respected, browser UA only for the still-open check.
- **Privacy:** personal settings live in git-ignored `config.local.json`; `cache/`, `output/`, `samples/`, `.env*` are ignored.
- **README** is written for a first-time reader, with a concrete example run that adds up.

---

## Priority 0 — Add CI (GitHub Actions)

The only repo of the three without CI. Tests are hermetic (HTTP stubbed, temp folders, no API keys), so this is a 15-line workflow and should be the first thing added.

Create `.github/workflows/ci.yml`:

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm run typecheck
      - run: npm test
```

- [ ] Add `.github/workflows/ci.yml` (Node 24, `npm ci`, typecheck, test)
- [ ] Confirm it passes on a PR, then enable branch protection on `main` (require the check)
- [ ] Add Dependabot for `npm` and `github-actions`

---

## Priority 1 — Make it a reliable daily driver

Right now a run only happens when I remember to type `npm start`. The tool is only useful if it runs consistently and tells me what is new.

- [ ] **Schedule a run** — either GitHub Actions cron (free, but the repo is public, so never commit `config.local.json`; use repo secrets for `JOB_SCOUT_CONTACT` and keep private exclusions out of CI output) **or** a local `launchd`/cron job on the laptop (keeps everything private). Pick one.
- [ ] **Digest** — send a short notification when a run keeps new jobs: Telegram bot message or email with the **Eligible** and **Check** titles/links, and a count of seen/skipped. Keep the full review file as the source of truth.
- [ ] **Fail loudly** — if a source fails or returns zero jobs (API shape changed), report it in the digest, not only in the dropped file.
- [ ] **Prune old outputs** — delete or archive `output/` and `cache/` files older than ~90 days so review runs stay fast.

**Exit criteria:** a week of scheduled runs with at least one new job arriving as a notification, without manual intervention.

---

## Priority 2 — Close the application loop

The CSV columns match my application tracker spreadsheet, but nothing records what I did with a posting.

- [ ] **Status tracking** — a small file (e.g. `data/applications.json` or a local SQLite DB, git-ignored) keyed by posting URL: `new → applied | skipped | rejected | interview | offer`, with a note and date.
- [ ] **Skip-list feedback** — when I mark a posting `skipped`, optionally add its company/title pattern to `config.local.json` so it is not surfaced again.
- [ ] **Export applied rows** into the tracker CSV, or add an `--update-tracker` command.
- [ ] **Outcome stats** — a one-line summary after each run: new this week, applied, awaiting reply.

**Exit criteria:** I can go from review file → applied → follow-up without editing a spreadsheet by hand.

---

## Priority 3 — Keep filters accurate as boards change

The rules are regex/keyword-heavy and will drift as postings change wording. The dropped file and tests keep that visible, but it needs a maintenance habit.

- [ ] **Weekly 10-minute review** of `dropped-*.md` top reasons: look for false drops (eligible jobs dropped for a bad phrase) and add a test + rule fix when found.
- [ ] **New source playbook** in `docs/filter-rules.md`: what to check (terms, rate limits, fixture) before adding a board; revisit We Work Remotely only if terms become checkable.
- [ ] **Optional LLM tie-breaker** for borderline "Check" postings only (e.g. summarize "is this really junior-friendly and remote-eligible from Kosovo?"). Must stay opt-in, cached, and budget-capped; deterministic filters remain the default and the source of truth. Could reuse `ai-output-checker` over HTTP if deployed, or a small direct model call.
- [ ] **ATS slug quality** — `--check-boards` already warns that a slug can resolve to another company; consider saving one sample posting per board to verify.

**Exit criteria:** dropped-file review happens weekly; any new board or false-drop fix lands with a fixture and a test.

---

## Priority 4 — Repo hygiene and polish

- [ ] **Decide on `job-scout-private`** — confirm whether it is an old copy or still used; remove or archive it so there is one source of truth.
- [ ] **Add a `LICENSE`** (e.g. MIT) if the code should be reusable; without one, others have no rights to use it even though the repo is public.
- [ ] **Add a "Next steps" link** from the README to this file.
- [ ] **Tag `v0.1.0`** once CI + scheduling are in place.
- [ ] **CV / portfolio line** once it is running daily: "Built a CLI that pulls remote jobs from 9 public APIs, filters 2,300+ postings per run with an auditable drop log (231 tests, CI), and flags new junior-friendly remote roles." Pairs well with Evalboard and ai-output-checker as one story: extraction, checking, evaluation.

---

## Deliberately not building

- **Auto-applying or auto-messaging recruiters** — the tool never applies anywhere; I read the review file and decide.
- **Scraping sites whose terms cannot be checked** (e.g. We Work Remotely RSS) or ignoring rate limits.
- **A multi-user SaaS / billing / database server** — it is a personal tool that runs from the CLI; SQLite or JSON files are enough.
- **Storing real credentials, contacts, or application history in the public repo.**

---

## Start here (in order)

1. Add `.github/workflows/ci.yml` and confirm CI is green on a PR.
2. Add a schedule (local cron or Actions) + a Telegram/email digest for new Eligible jobs.
3. Add the application status tracker (Priority 2) so the CSV loop closes.
4. Weekly dropped-file review; add tests/fixes when rules drift.
5. Clean up `job-scout-private`, add a LICENSE, link this file from the README, tag `v0.1.0`.
