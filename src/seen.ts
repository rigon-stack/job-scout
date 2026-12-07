// A kept job counts as already seen if it appeared in any earlier review
// file in output/ (old review-YYYY-MM-DD.md names and the stamped
// review-YYYY-MM-DD_HHMM.md ones): same link, or same company + role after
// normalizing. Seen jobs are skipped completely; the review file lists only
// new ones. No earlier review files -> everything is new.
import { readdir, readFile } from "node:fs/promises";
import { normaliseUrl } from "./pipeline.ts";
import { isRunFile, OUTPUT_DIR } from "./runFiles.ts";
import type { ClassifiedJob } from "./types.ts";

export type SeenEntry = { company: string; role: string; link: string };

// Splits a markdown table row on "|" that mdCell didn't escape as "\|".
function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.replace(/\\\|/g, "|").trim());
}

// Reads every table in a review file. Columns are found by header name, so
// older layouts ("Verdict and reason") work too.
export function parseReview(text: string): SeenEntry[] {
  const entries: SeenEntry[] = [];
  let cols: { company: number; role: number; link: number } | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith("|")) {
      cols = null;
      continue;
    }
    const cells = splitRow(line);
    if (cells[0] === "#") {
      const at = (name: string) => cells.findIndex((c) => c.toLowerCase() === name);
      cols = { company: at("company"), role: at("role"), link: at("link") };
      continue;
    }
    if (!cols || /^-+$/.test(cells[0])) continue;
    const get = (i: number) => (i >= 0 ? (cells[i] ?? "") : "");
    entries.push({ company: get(cols.company), role: get(cols.role), link: get(cols.link) });
  }
  return entries;
}

// Postings from every review file already in output/. Call this before the
// run writes its own review file: each run gets a new file name, so every
// file found here is from an earlier run (also one from earlier today).
export async function loadEarlierReviews(dir: URL = OUTPUT_DIR): Promise<SeenEntry[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const earlier = names.filter((n) => isRunFile(n, "review", "md")).sort();
  const entries: SeenEntry[] = [];
  for (const n of earlier) entries.push(...parseReview(await readFile(new URL(n, dir), "utf8")));
  return entries;
}

// Gender tags like "(m/f/d)", "(m/w/d)", "(f/m/x)", "(all genders)".
const GENDER_TAG = /\(\s*(?:[mfwdx]\s*\/\s*){1,3}[mfwdx]\s*\)|\b(?:[mfwdx]\/){2,3}[mfwdx]\b|\(\s*all genders\s*\)/gi;
// Words that differ between copies of the same posting.
const NOISE_WORDS = new Set(["remote", "hybrid", "inc", "llc", "ltd", "gmbh"]);

// "Acme, Inc." -> "acme"; "Frontend Engineer (m/f/d) - Remote" -> "frontend engineer"
export function normaliseName(s: string): string {
  return s
    .toLowerCase()
    .replace(GENDER_TAG, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((w) => w !== "" && !NOISE_WORDS.has(w))
    .join(" ");
}

const companyRoleKey = (company: string, role: string) => `${normaliseName(company)}|${normaliseName(role)}`;

// Splits kept jobs into new ones and the ones already seen (`seen`, listed
// in the dropped file by count and source only).
export function skipSeen(
  jobs: ClassifiedJob[],
  entries: SeenEntry[],
): { fresh: ClassifiedJob[]; skipped: number; seen: ClassifiedJob[] } {
  const links = new Set(entries.filter((e) => e.link !== "").map((e) => normaliseUrl(e.link)));
  const names = new Set(
    entries
      .filter((e) => normaliseName(e.company) !== "" && normaliseName(e.role) !== "")
      .map((e) => companyRoleKey(e.company, e.role)),
  );
  const isSeen = (j: ClassifiedJob) => links.has(normaliseUrl(j.url)) || names.has(companyRoleKey(j.company, j.title));
  const fresh = jobs.filter((j) => !isSeen(j));
  const seen = jobs.filter(isSeen);
  return { fresh, skipped: seen.length, seen };
}
