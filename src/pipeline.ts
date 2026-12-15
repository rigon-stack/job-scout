import { classify, classifyRole, eligibilityDrop, employmentDrop, levelDrop, notAnOpeningDrop, roleDrop } from "./classify.ts";
import { CORE_STACK, EXCLUDED_EMPLOYMENT } from "./rules.ts";
import { daysAgo, formatDate } from "./text.ts";
import type { ClassifiedJob, Drop, Job, SourceName } from "./types.ts";

// One line of the terminal summary: how many jobs a step removed, and why.
export type StepReport = { step: string; before: number; dropped: number; reasons: Map<string, number> };

const TRACKING_PARAMS = /^(utm_.*|ref|source|src|gh_src|lever-source)$/i;

// "https://www.Example.com/jobs/1/?utm_source=x" -> "example.com/jobs/1"
// Other query params are kept: "job?id=1" and "job?id=2" are different jobs.
export function normaliseUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) if (TRACKING_PARAMS.test(key)) u.searchParams.delete(key);
    const host = u.host.toLowerCase().replace(/^www\./, "");
    const query = u.searchParams.toString();
    return host + u.pathname.replace(/\/+$/, "") + (query ? `?${query}` : "");
  } catch {
    return url.trim().toLowerCase();
  }
}

const normaliseText = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// One removed posting, for output/dropped-<date>.md.
export type DropRecord = { job: Job; step: string; reason: string; detail: string };

// Every posting a step removes goes through DropLog.drop(), the ONLY way to
// remove one, so each has a line in the dropped file. Step reports (the
// terminal summary) are counted from the same records.
export class DropLog {
  readonly records: DropRecord[] = [];

  drop(job: Job, step: string, d: Drop): void {
    this.records.push({ job, step, reason: d.reason, detail: d.detail });
  }

  report(step: string, before: number): StepReport {
    const reasons = new Map<string, number>();
    let dropped = 0;
    for (const r of this.records) {
      if (r.step !== step) continue;
      dropped++;
      reasons.set(r.reason, (reasons.get(r.reason) ?? 0) + 1);
    }
    return { step, before, dropped, reasons };
  }
}

// Keeps the first copy of each job. Sources are fetched with company boards
// first, so a direct company posting wins over an aggregator copy.
// "Same company + title" only counts across DIFFERENT sources: one company
// board often lists the same title twice for different regions (US and EMEA),
// and we must not throw away the EMEA one.
export function dedupe(jobs: Job[], log = new DropLog()): { kept: Job[]; report: StepReport } {
  const step = "Duplicates";
  const firstByUrl = new Map<string, Job>();
  const firstByCompanyTitle = new Map<string, Job>();
  const kept: Job[] = [];

  for (const job of jobs) {
    const urlKey = normaliseUrl(job.url);
    const ctKey = `${normaliseText(job.company)}|${normaliseText(job.title)}`;
    const sameUrl = firstByUrl.get(urlKey);
    const sameCt = firstByCompanyTitle.get(ctKey);
    if (sameUrl) {
      log.drop(job, step, { reason: "same URL", detail: `duplicate of ${sameUrl.source} posting ${sameUrl.url}` });
      continue;
    }
    if (sameCt && sameCt.source !== job.source) {
      log.drop(job, step, { reason: "same company + title", detail: `duplicate of ${sameCt.source} posting ${sameCt.url}` });
      continue;
    }
    firstByUrl.set(urlKey, job);
    if (!sameCt) firstByCompanyTitle.set(ctKey, job);
    kept.push(job);
  }
  return { kept, report: log.report(step, jobs.length) };
}

export function isTooOld(job: Job, now: Date, maxAgeDays: number): boolean {
  const age = daysAgo(job.postedAt, now);
  return age !== null && age > maxAgeDays; // undated jobs are kept
}

// Runs one filter step: keeps jobs where `dropFor` returns null and records
// the rest in the log.
function filterStep<T extends Job>(log: DropLog, step: string, items: T[], dropFor: (item: T) => Drop | null) {
  const kept: T[] = [];
  for (const item of items) {
    const d = dropFor(item);
    if (d === null) kept.push(item);
    else log.drop(item, step, d);
  }
  return { kept, report: log.report(step, items.length) };
}

export type AgeRule = { maxAgeDays: number; boardSources: SourceName[]; boardMaxAgeDays: number };

// The excludedCompanies entry the company name matches, or null. Any case,
// punctuation ignored, whole words: "Zentrova" matches "Zentrova Ltd" and
// "zentrova", not "Zentrovaland".
export function excludedCompanyMatch(company: string, excluded: string[]): string | null {
  const name = ` ${normaliseText(company)} `;
  return excluded.find((e) => normaliseText(e) !== "" && name.includes(` ${normaliseText(e)} `)) ?? null;
}

export function runPipeline(jobs: Job[], now: Date, age: AgeRule & { excludedCompanies?: string[] }) {
  const log = new DropLog();
  const reports: StepReport[] = [];

  const unique = dedupe(jobs, log);
  reports.push(unique.report);

  // Company boards only list open jobs, so they get a longer limit.
  const fresh = filterStep(log, "Age", unique.kept, (j) => {
    const limit = age.boardSources.includes(j.source) ? age.boardMaxAgeDays : age.maxAgeDays;
    if (!isTooOld(j, now, limit)) return null;
    const posted = `posted ${daysAgo(j.postedAt, now)} days ago (${j.postedAt ? formatDate(j.postedAt) : "?"})`;
    return { reason: `older than ${limit} days (${j.source})`, detail: posted };
  });
  reports.push(fresh.report);

  const opening = filterStep(log, "Real opening", fresh.kept, notAnOpeningDrop);
  reports.push(opening.report);

  // Companies in config.excludedCompanies (config.local.json): always dropped.
  const allowed = filterStep(log, "Excluded company", opening.kept, (j) => {
    const hit = excludedCompanyMatch(j.company, age.excludedCompanies ?? []);
    return hit ? { reason: "excluded company", detail: `excluded company: "${j.company}" matches "${hit}" in excludedCompanies` } : null;
  });
  reports.push(allowed.report);

  const classified = allowed.kept.map((j) => classify(j, now));

  const eligible = filterStep(log, "Eligibility", classified, eligibilityDrop);
  reports.push(eligible.report);

  const level = filterStep(log, "Level", eligible.kept, (j) => levelDrop(j));
  reports.push(level.report);

  const role = filterStep(log, "Role", level.kept, roleDrop);
  reports.push(role.report);

  // Jobs kept only thanks to their stack are always "Check". The original
  // location verdict is kept in `detail` so it still shows up in Notes.
  const roleChecked = role.kept.map((j): ClassifiedJob => {
    const r = classifyRole(j);
    if (r.decision !== "check") return j;
    const e = j.eligibility;
    // General application / outside my usual lane: the location reason stays,
    // the note is a flag, and the verdict is always Check.
    if (r.note) {
      const flags = j.flags.some((f) => f.reason === r.note!.reason) ? j.flags : [r.note, ...j.flags];
      return { ...j, flags, eligibility: { ...e, verdict: e.verdict === "Eligible" ? "Check" : e.verdict } };
    }
    return {
      ...j,
      eligibility: {
        verdict: "Check",
        reason: "title not in my lane list, but stack matches",
        detail: `${r.reason}; location: ${e.verdict}, ${e.reason}`,
        workSetup: e.workSetup,
      },
    };
  });

  // Titles in my lane (ROLE_INCLUDE) and postings with a Role-step Check note
  // (general application, title outside my usual lane) skip this rule: with
  // no core stack they stay Check with the extra note "no core stack listed".
  // Every other posting needs a core match.
  const skipsStack = (j: ClassifiedJob) => {
    const r = classifyRole(j);
    return r.decision === "keep" || r.note !== undefined;
  };
  const stack = filterStep(log, "Stack", roleChecked, (j) =>
    j.stack.core.length === 0 && !skipsStack(j)
      ? { reason: "no core stack match", detail: `none of ${CORE_STACK.map((r) => r.label).join("/")} in title, tags or description` }
      : null,
  );
  reports.push(stack.report);
  stack.kept = stack.kept.map((j): ClassifiedJob =>
    j.stack.core.length === 0 ? { ...j, flags: [...j.flags, { reason: "no core stack listed", detail: "" }] } : j,
  );

  // Intern postings were already checked by the Level step, so they pass here.
  // Other Internship-kind jobs (working student, trainee) are still dropped.
  const employment = filterStep(log, "Employment type", stack.kept, (j) => employmentDrop(j, EXCLUDED_EMPLOYMENT));
  reports.push(employment.report);

  // One board can post the same role per region. Now that the non-eligible
  // regions are gone, keep only one row per company + title for the tracker.
  const firstRow = new Map<string, ClassifiedJob>();
  const oneRow = filterStep(log, "Same role, 2nd region", employment.kept, (j) => {
    const key = `${normaliseText(j.company)}|${normaliseText(j.title)}`;
    const first = firstRow.get(key);
    if (first) return { reason: "already listed", detail: `same company + title as ${first.url} (${first.locationText || "no location"})` };
    firstRow.set(key, j);
    return null;
  });
  reports.push(oneRow.report);

  // Any review flag (stretch, no level stated, required language, Python-heavy,
  // old repost) makes the verdict "Check". The location reason is kept.
  const flagged = oneRow.kept.map((j): ClassifiedJob =>
    j.flags.length > 0 && j.eligibility.verdict === "Eligible"
      ? { ...j, eligibility: { ...j.eligibility, verdict: "Check" } }
      : j,
  );
  const flagCounts = new Map<string, number>();
  for (const j of flagged) for (const f of j.flags) flagCounts.set(f.reason, (flagCounts.get(f.reason) ?? 0) + 1);

  // Best matches first: Eligible before Check, then more stack matches, then newest.
  const kept: ClassifiedJob[] = flagged.sort(
    (a, b) =>
      Number(b.eligibility.verdict === "Eligible") - Number(a.eligibility.verdict === "Eligible") ||
      b.stack.core.length + b.stack.bonus.length - (a.stack.core.length + a.stack.bonus.length) ||
      (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0),
  );

  return { kept, reports, flagCounts, dropped: log.records };
}
