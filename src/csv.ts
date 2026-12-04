import { mkdir, writeFile } from "node:fs/promises";
import { daysAgo, formatDate } from "./text.ts";
import type { ClassifiedJob, SourceName } from "./types.ts";

// Same columns, same order as the "Applications" tab of the Google Sheet
// (column Q, Furthest stage, stays empty for new rows), plus "Open" at the end.
export const TRACKER_COLUMNS = [
  "Company",
  "Tier",
  "Role",
  "Job link",
  "Source",
  "Date applied",
  "Work setup",
  "Type",
  "Level",
  "Status",
  "Last update",
  "Next step",
  "Next step date",
  "Contact",
  "Salary range",
  "Notes",
  // Not a tracker column: the still-open check (open / closed / unknown /
  // not checked). Last, so the tracker columns above keep their positions.
  "Open",
] as const;

// The sheet's "Source" dropdown only allows its own list (LinkedIn, Company
// site, Referral, ..., Himalayas, Other). Company boards are "Company site",
// Himalayas is "Himalayas", other aggregators are "Other", and Notes says
// "via Remotive" etc. to credit them.
const SHEET_SOURCE: Record<SourceName, string> = {
  Greenhouse: "Company site",
  Lever: "Company site",
  Ashby: "Company site",
  Remotive: "Other",
  "Remote OK": "Other",
  Himalayas: "Himalayas",
  Arbeitnow: "Other",
  Jobicy: "Other",
  "Working Nomads": "Other",
};

// Tracker date format: "10 Oct 2026".
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function trackerDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

// "posted 12 days ago (2026-09-20)", "posted today (…)", "no posted date"
export function postedText(postedAt: Date | null, now: Date): string {
  const days = daysAgo(postedAt, now);
  if (postedAt === null || days === null) return "no posted date";
  const ago = days === 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`;
  return `posted ${ago} (${formatDate(postedAt)})`;
}

// "open", "closed (HTTP 404)", "unknown (timeout after 10 s)", "not checked".
export function openText(job: Pick<ClassifiedJob, "open">): string {
  const o = job.open;
  if (!o) return "not checked";
  return o.status === "open" || o.status === "not checked" ? o.status : `${o.status} (${o.detail})`;
}

export function buildNotes(job: ClassifiedJob, now: Date): string {
  const e = job.eligibility;
  const stack = [...job.stack.core, ...job.stack.bonus.map((b) => `+${b}`)].join(", ");
  const level = job.level.detail ? `${job.level.level} (${job.level.reason}: "${job.level.detail}")` : job.level.level;
  return [
    `${e.verdict}: ${e.reason}${e.detail ? ` ("${e.detail}")` : ""}`,
    `Level: ${level}`,
    ...(job.flags.length > 0 ? [`Check: ${job.flags.map((f) => f.reason).join("; ")}`] : []),
    `Stack: ${stack}`,
    postedText(job.postedAt, now),
    `via ${job.source}`,
  ].join(" | ");
}

export function toTrackerRow(job: ClassifiedJob, now: Date): string[] {
  const type = job.employment === "Full-time" || job.employment === "Contract" ? job.employment : "";
  const row: Record<(typeof TRACKER_COLUMNS)[number], string> = {
    Company: job.company,
    Tier: "",
    Role: job.title,
    "Job link": job.url,
    Source: SHEET_SOURCE[job.source],
    "Date applied": "",
    "Work setup": job.eligibility.workSetup,
    Type: type,
    Level: job.level.level,
    Status: "To apply",
    "Last update": trackerDate(now),
    "Next step": "",
    "Next step date": "",
    Contact: "",
    "Salary range": job.salary ?? "",
    Notes: buildNotes(job, now),
    Open: openText(job),
  };
  return TRACKER_COLUMNS.map((c) => safeCell(row[c]));
}

// Text from the internet starting with = + - @ (even after spaces/tabs) would
// be run as a formula by Google Sheets / Excel. A leading apostrophe makes it
// plain text.
export function safeCell(value: string): string {
  return /^\s*[=+\-@]/.test(value) ? `'${value.trimStart()}` : value;
}

export function toCsv(rows: string[][]): string {
  const escape = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map((r) => r.map(escape).join(",")).join("\r\n") + "\r\n";
}

// Writes output/jobs-YYYY-MM-DD.csv (with a header row) and returns its path.
// This is the only output: rows are reviewed and added to the sheet by hand.
export async function writeCsv(jobs: ClassifiedJob[], now: Date): Promise<string> {
  const dir = new URL("../output/", import.meta.url);
  await mkdir(dir, { recursive: true });
  const name = `jobs-${formatDate(now)}.csv`;
  const rows = jobs.map((j) => toTrackerRow(j, now));
  await writeFile(new URL(name, dir), toCsv([[...TRACKER_COLUMNS], ...rows]));
  return `output/${name}`;
}
