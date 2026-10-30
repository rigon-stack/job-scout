// Writes output/review-YYYY-MM-DD.md: a readable table of the kept jobs, for
// reviewing before adding them to the tracker by hand.
import { mkdir, writeFile } from "node:fs/promises";
import { postedText } from "./csv.ts";
import { formatDate } from "./text.ts";
import type { ClassifiedJob } from "./types.ts";

// A "|" inside a cell would end the cell, and a newline would end the row.
export function mdCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\s*[\r\n]+\s*/g, " ").trim();
}

export function toReviewMarkdown(jobs: ClassifiedJob[], now: Date): string {
  const eligible = jobs.filter((j) => j.eligibility.verdict === "Eligible").length;
  const header = [
    `# Job review ${formatDate(now)}`,
    "",
    `${jobs.length} jobs: ${eligible} Eligible, ${jobs.length - eligible} Check. Eligible first.`,
    "",
    "| # | Company | Role | Source | Verdict and reason | Posted | Link |",
    "|---|---|---|---|---|---|---|",
  ];
  const rows = jobs.map((j, i) => {
    const e = j.eligibility;
    const verdict = `**${e.verdict}**: ${e.reason}${e.detail ? ` (${e.detail})` : ""}`;
    const cells = [String(i + 1), j.company, j.title, j.source, verdict, postedText(j.postedAt, now), j.url];
    return `| ${cells.map(mdCell).join(" | ")} |`;
  });
  return [...header, ...rows, ""].join("\n");
}

export async function writeReview(jobs: ClassifiedJob[], now: Date): Promise<string> {
  const dir = new URL("../output/", import.meta.url);
  await mkdir(dir, { recursive: true });
  const name = `review-${formatDate(now)}.md`;
  await writeFile(new URL(name, dir), toReviewMarkdown(jobs, now));
  return `output/${name}`;
}
