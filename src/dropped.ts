// Writes output/dropped-YYYY-MM-DD.md: every posting the filters removed, with
// the step, the reason and the exact evidence, so nothing disappears silently.
// Postings skipped as seen (in an earlier review) are only counted.
import { mkdir, writeFile } from "node:fs/promises";
import type { DropRecord } from "./pipeline.ts";
import { formatDate } from "./text.ts";
import type { Job } from "./types.ts";

export type DroppedCounts = { fetched: number; kept: number; seen: Job[]; dropped: DropRecord[] };

// A line must stay one line, and "·" separates the fields.
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim() || "(empty)";

const byCount = <K>(m: Map<K, number>) => [...m].sort((a, b) => b[1] - a[1]);

function countBy<T>(items: T[], key: (item: T) => string): Map<string, number> {
  const m = new Map<string, number>();
  for (const item of items) m.set(key(item), (m.get(key(item)) ?? 0) + 1);
  return m;
}

const groupKey = (d: DropRecord) => `${d.step}: ${d.reason}`;

export function toDroppedMarkdown(c: DroppedCounts, now: Date): string {
  const lines = [
    `# Dropped postings ${formatDate(now)}`,
    "",
    `- Fetched: ${c.fetched}`,
    `- Kept (new, in the review): ${c.kept}`,
    `- Dropped by filters: ${c.dropped.length}`,
    `- Skipped as seen in an earlier review: ${c.seen.length}`,
    "",
  ];
  if (c.fetched !== c.kept + c.dropped.length + c.seen.length) {
    lines.push(`**Counts don't add up: ${c.fetched} fetched ≠ ${c.kept} + ${c.dropped.length} + ${c.seen.length}.**`, "");
  }

  lines.push("## Drops per reason", "");
  const groups = byCount(countBy(c.dropped, groupKey));
  for (const [key, n] of groups) lines.push(`- ${n} · ${key}`);
  if (groups.length === 0) lines.push("- none");

  lines.push("", "## Skipped as seen, per source", "");
  const seenBySource = byCount(countBy(c.seen, (j) => j.source));
  for (const [source, n] of seenBySource) lines.push(`- ${n} · ${source}`);
  if (seenBySource.length === 0) lines.push("- none");

  lines.push("", "## Every dropped posting", "", "title · company · source · location · reason · URL");
  for (const [key] of groups) {
    lines.push("", `### ${key}`, "");
    for (const d of c.dropped.filter((r) => groupKey(r) === key)) {
      const j = d.job;
      lines.push(`- ${[j.title, j.company, j.source, j.locationText, d.detail, j.url].map(oneLine).join(" · ")}`);
    }
  }
  return [...lines, ""].join("\n");
}

export async function writeDropped(c: DroppedCounts, now: Date): Promise<string> {
  const dir = new URL("../output/", import.meta.url);
  await mkdir(dir, { recursive: true });
  const name = `dropped-${formatDate(now)}.md`;
  await writeFile(new URL(name, dir), toDroppedMarkdown(c, now));
  return `output/${name}`;
}
