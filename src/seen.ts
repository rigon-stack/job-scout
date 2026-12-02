// data/seen.csv: postings I've already looked at or applied to (my
// application history, not in git). Columns: company, role, link, status, date.
// A kept job counts as seen if its link matches, or if company + role match
// after normalizing. Seen jobs leave the main list and get their own section
// in the review file. No file -> nothing changes.
import { readFile } from "node:fs/promises";
import { normaliseUrl } from "./pipeline.ts";
import type { ClassifiedJob } from "./types.ts";

export type SeenEntry = { company: string; role: string; link: string; status: string; date: string };
export type SeenJob = { job: ClassifiedJob; entry: SeenEntry };

export const SEEN_PATH = new URL("../data/seen.csv", import.meta.url);

// Minimal RFC 4180 parser: quoted fields, "" escapes, commas/newlines in quotes.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push(field), (field = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field), rows.push(row), (row = []), (field = "");
    } else field += c;
  }
  if (field !== "" || row.length > 0) row.push(field), rows.push(row);
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

// The first row is the header; columns are found by name, so their order
// doesn't matter.
export function parseSeen(text: string): SeenEntry[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const col = (name: string) => header.findIndex((h) => h.trim().toLowerCase() === name);
  const idx = { company: col("company"), role: col("role"), link: col("link"), status: col("status"), date: col("date") };
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
  return rows.map((r) => ({
    company: get(r, idx.company),
    role: get(r, idx.role),
    link: get(r, idx.link),
    status: get(r, idx.status),
    date: get(r, idx.date),
  }));
}

// null when the file doesn't exist.
export async function loadSeen(path: URL | string = SEEN_PATH): Promise<SeenEntry[] | null> {
  try {
    return parseSeen(await readFile(path, "utf8"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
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

export function findSeen(job: ClassifiedJob, entries: SeenEntry[]): SeenEntry | null {
  const url = normaliseUrl(job.url);
  const byLink = entries.find((e) => e.link !== "" && normaliseUrl(e.link) === url);
  if (byLink) return byLink;
  const key = companyRoleKey(job.company, job.title);
  return (
    entries.find((e) => normaliseName(e.company) !== "" && normaliseName(e.role) !== "" && companyRoleKey(e.company, e.role) === key) ??
    null
  );
}

// "Seen (Applied 2026-11-20)"
export function seenVerdict(entry: SeenEntry): string {
  const inner = [entry.status, entry.date].filter((v) => v !== "").join(" ");
  return inner ? `Seen (${inner})` : "Seen";
}

// Splits kept jobs into new ones and already-seen ones. entries === null
// (no file) keeps everything as new.
export function splitSeen(jobs: ClassifiedJob[], entries: SeenEntry[] | null): { fresh: ClassifiedJob[]; seen: SeenJob[] } {
  if (!entries) return { fresh: jobs, seen: [] };
  const fresh: ClassifiedJob[] = [];
  const seen: SeenJob[] = [];
  for (const job of jobs) {
    const entry = findSeen(job, entries);
    if (entry) seen.push({ job, entry });
    else fresh.push(job);
  }
  return { fresh, seen };
}
