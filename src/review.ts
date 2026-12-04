// Writes output/review-YYYY-MM-DD.md: a readable table of the kept jobs, for
// reviewing before adding them to the tracker by hand.
import { mkdir, writeFile } from "node:fs/promises";
import { openText, postedText } from "./csv.ts";
import { formatDate } from "./text.ts";
import type { ClassifiedJob } from "./types.ts";

// A "|" inside a cell would end the cell, and a newline would end the row.
export function mdCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\s*[\r\n]+\s*/g, " ").trim();
}

// Evidence text can be long (Himalayas lists ~50 countries), so it's cut.
export function shorten(value: string, max = 120): string {
  const v = value.replace(/\s+/g, " ").trim();
  return v.length > max ? `${v.slice(0, max - 1).trimEnd()}…` : v;
}

// Every reason and note for one job: the location verdict's reason, then each
// review flag ("stretch: asks 2 years", "requires German", ...).
export function reasonsText(job: ClassifiedJob): string {
  const e = job.eligibility;
  const parts = [`${e.reason}${e.detail ? ` (${shorten(e.detail)})` : ""}`];
  for (const f of job.flags) parts.push(`**${f.reason}**${f.detail ? ` ("${shorten(f.detail, 80)}")` : ""}`);
  return parts.join("; ");
}

export function levelText(job: ClassifiedJob): string {
  const l = job.level;
  return l.detail ? `${l.level} (${l.reason}: "${shorten(l.detail, 60)}")` : l.level;
}

// new / skipped as seen (in an earlier review file) / dropped by filters
export type RunCounts = { skippedSeen: number; dropped: number };

export function toReviewMarkdown(jobs: ClassifiedJob[], now: Date, counts?: RunCounts): string {
  const eligible = jobs.filter((j) => j.eligibility.verdict === "Eligible").length;
  const header = [
    `# Job review ${formatDate(now)}`,
    "",
    ...(counts
      ? [`${jobs.length} new, ${counts.skippedSeen} skipped as seen, ${counts.dropped} dropped by filters.`, ""]
      : []),
    `${jobs.length} jobs: ${eligible} Eligible, ${jobs.length - eligible} Check. Eligible first.`,
    "",
    "| # | Company | Role | Source | Verdict | Reasons and notes | Level | Posted | Link | Open |",
    "|---|---|---|---|---|---|---|---|---|---|",
  ];
  const rows = jobs.map((j, i) => {
    const cells = [
      String(i + 1),
      j.company,
      j.title,
      j.source,
      `**${j.eligibility.verdict}**`,
      reasonsText(j),
      levelText(j),
      postedText(j.postedAt, now),
      j.url,
      openText(j),
    ];
    return `| ${cells.map(mdCell).join(" | ")} |`;
  });
  return [...header, ...rows, "", ...notOpenSection(jobs), ""].join("\n");
}

// Closed and unknown postings again, at the end, as a list (not a table, so
// the seen-list reader doesn't count them twice). Numbers match the table.
function notOpenSection(jobs: ClassifiedJob[]): string[] {
  if (jobs.every((j) => !j.open || j.open.status === "not checked")) return ["Still-open check: not run."];
  const lines: string[] = [];
  for (const status of ["closed", "unknown"] as const) {
    const hits = jobs.map((j, i) => ({ j, n: i + 1 })).filter(({ j }) => j.open?.status === status);
    lines.push(`## ${status === "closed" ? "Closed" : "Unknown"} (still-open check): ${hits.length}`, "");
    for (const { j, n } of hits) lines.push(`- #${n} ${mdCell(j.company)} · ${mdCell(j.title)} · ${j.open!.detail} · ${j.url}`);
    if (hits.length === 0) lines.push("- none");
    lines.push("");
  }
  return lines;
}

export async function writeReview(jobs: ClassifiedJob[], now: Date, counts?: RunCounts): Promise<string> {
  const dir = new URL("../output/", import.meta.url);
  await mkdir(dir, { recursive: true });
  const name = `review-${formatDate(now)}.md`;
  await writeFile(new URL(name, dir), toReviewMarkdown(jobs, now, counts));
  return `output/${name}`;
}
