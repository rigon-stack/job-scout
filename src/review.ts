// Writes output/review-YYYY-MM-DD.md: a readable table of the kept jobs, for
// reviewing before adding them to the tracker by hand.
import { mkdir, writeFile } from "node:fs/promises";
import { postedText } from "./csv.ts";
import { formatDate } from "./text.ts";
import { seenVerdict, type SeenJob } from "./seen.ts";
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

function jobRow(j: ClassifiedJob, n: number, verdict: string, now: Date): string {
  const cells = [
    String(n),
    j.company,
    j.title,
    j.source,
    `**${verdict}**`,
    reasonsText(j),
    levelText(j),
    postedText(j.postedAt, now),
    j.url,
  ];
  return `| ${cells.map(mdCell).join(" | ")} |`;
}

const TABLE_HEAD = [
  "| # | Company | Role | Source | Verdict | Reasons and notes | Level | Posted | Link |",
  "|---|---|---|---|---|---|---|---|---|",
];

// `seen` jobs (already in data/seen.csv) go in their own section at the end.
export function toReviewMarkdown(jobs: ClassifiedJob[], now: Date, seen: SeenJob[] = []): string {
  const eligible = jobs.filter((j) => j.eligibility.verdict === "Eligible").length;
  const header = [
    `# Job review ${formatDate(now)}`,
    "",
    `${jobs.length} jobs: ${eligible} Eligible, ${jobs.length - eligible} Check. Eligible first.`,
    "",
    ...TABLE_HEAD,
  ];
  const rows = jobs.map((j, i) => jobRow(j, i + 1, j.eligibility.verdict, now));
  const seenSection =
    seen.length === 0
      ? []
      : [
          "",
          "## Already seen",
          "",
          `${seen.length} jobs already in data/seen.csv.`,
          "",
          ...TABLE_HEAD,
          ...seen.map((s, i) => jobRow(s.job, i + 1, seenVerdict(s.entry), now)),
        ];
  return [...header, ...rows, ...seenSection, ""].join("\n");
}

export async function writeReview(jobs: ClassifiedJob[], now: Date, seen: SeenJob[] = []): Promise<string> {
  const dir = new URL("../output/", import.meta.url);
  await mkdir(dir, { recursive: true });
  const name = `review-${formatDate(now)}.md`;
  await writeFile(new URL(name, dir), toReviewMarkdown(jobs, now, seen));
  return `output/${name}`;
}
