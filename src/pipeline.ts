import { classify, classifyRole, internshipSignal, levelDropReason, notAnOpeningReason } from "./classify.ts";
import { EXCLUDED_EMPLOYMENT } from "./rules.ts";
import { daysAgo } from "./text.ts";
import type { ClassifiedJob, Job, SourceName } from "./types.ts";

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

// Keeps the first copy of each job. Sources are fetched with company boards
// first, so a direct company posting wins over an aggregator copy.
// "Same company + title" only counts across DIFFERENT sources: one company
// board often lists the same title twice for different regions (US and EMEA),
// and we must not throw away the EMEA one.
export function dedupe(jobs: Job[]): { kept: Job[]; report: StepReport } {
  const seenUrls = new Set<string>();
  const sourceByCompanyTitle = new Map<string, string>();
  const kept: Job[] = [];
  const reasons = new Map<string, number>();

  for (const job of jobs) {
    const urlKey = normaliseUrl(job.url);
    const ctKey = `${normaliseText(job.company)}|${normaliseText(job.title)}`;
    const firstSource = sourceByCompanyTitle.get(ctKey);
    const reason = seenUrls.has(urlKey)
      ? "same URL"
      : firstSource !== undefined && firstSource !== job.source
        ? "same company + title"
        : null;
    if (reason) {
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
      continue;
    }
    seenUrls.add(urlKey);
    if (firstSource === undefined) sourceByCompanyTitle.set(ctKey, job.source);
    kept.push(job);
  }
  return { kept, report: { step: "Duplicates", before: jobs.length, dropped: jobs.length - kept.length, reasons } };
}

export function isTooOld(job: Job, now: Date, maxAgeDays: number): boolean {
  const age = daysAgo(job.postedAt, now);
  return age !== null && age > maxAgeDays; // undated jobs are kept
}

// Runs one filter step: keeps jobs where `dropReason` returns null and
// counts the reasons for the rest.
function filterStep<T>(step: string, items: T[], dropReason: (item: T) => string | null) {
  const kept: T[] = [];
  const reasons = new Map<string, number>();
  for (const item of items) {
    const reason = dropReason(item);
    if (reason === null) kept.push(item);
    else reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  const report: StepReport = { step, before: items.length, dropped: items.length - kept.length, reasons };
  return { kept, report };
}

export type AgeRule = { maxAgeDays: number; boardSources: SourceName[]; boardMaxAgeDays: number };

export function runPipeline(jobs: Job[], now: Date, age: AgeRule) {
  const reports: StepReport[] = [];

  const unique = dedupe(jobs);
  reports.push(unique.report);

  // Company boards only list open jobs, so they get a longer limit.
  const fresh = filterStep("Age", unique.kept, (j) => {
    const limit = age.boardSources.includes(j.source) ? age.boardMaxAgeDays : age.maxAgeDays;
    return isTooOld(j, now, limit) ? `older than ${limit} days (${j.source})` : null;
  });
  reports.push(fresh.report);

  const opening = filterStep("Real opening", fresh.kept, notAnOpeningReason);
  reports.push(opening.report);

  const classified = opening.kept.map((j) => classify(j, now));

  const eligible = filterStep("Eligibility", classified, (j) =>
    j.eligibility.verdict === "Not eligible" ? j.eligibility.reason : null,
  );
  reports.push(eligible.report);

  const level = filterStep("Level", eligible.kept, levelDropReason);
  reports.push(level.report);

  const role = filterStep("Role", level.kept, (j) => {
    const r = classifyRole(j);
    return r.decision === "drop" ? r.reason : null;
  });
  reports.push(role.report);

  // Jobs kept only thanks to their stack are always "Check". The original
  // location verdict is kept in `detail` so it still shows up in Notes.
  const roleChecked = role.kept.map((j): ClassifiedJob => {
    const r = classifyRole(j);
    if (r.decision !== "check") return j;
    const e = j.eligibility;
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

  const stack = filterStep("Stack", roleChecked, (j) => (j.stack.core.length === 0 ? "no core stack match" : null));
  reports.push(stack.report);

  // Intern postings were already checked by the Level step, so they pass here.
  // Other Internship-kind jobs (working student, trainee) are still dropped.
  const employment = filterStep("Employment type", stack.kept, (j) =>
    EXCLUDED_EMPLOYMENT.includes(j.employment) && !internshipSignal(j) ? j.employment : null,
  );
  reports.push(employment.report);

  // One board can post the same role per region. Now that the non-eligible
  // regions are gone, keep only one row per company + title for the tracker.
  const seen = new Set<string>();
  const oneRow = filterStep("Same role, 2nd region", employment.kept, (j) => {
    const key = `${normaliseText(j.company)}|${normaliseText(j.title)}`;
    if (seen.has(key)) return "already listed";
    seen.add(key);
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

  return { kept, reports, flagCounts };
}
