// --check-boards: tries company slugs on Greenhouse, Lever and Ashby and
// reports which return jobs, so you know what to put in config.companies.
// Never cached: it asks the boards directly. Calls to one host stay
// config.delayMs apart (http.ts); the three platforms run side by side.
import { getJson } from "./http.ts";
import { ashbyToJob, type AshbyJob } from "./sources/ashby.ts";
import { greenhouseToJob, type GreenhouseJob } from "./sources/greenhouse.ts";
import { leverToJob, type LeverJob } from "./sources/lever.ts";
import type { Job } from "./types.ts";

export type Platform = "greenhouse" | "lever" | "ashby";
export const PLATFORMS: Platform[] = ["greenhouse", "lever", "ashby"];

export type BoardCheck = {
  slug: string;
  platform: Platform;
  // "jobs": board exists and lists jobs; "empty": exists, no jobs;
  // "not found": HTTP 404; "error": anything else (message in `error`).
  status: "jobs" | "empty" | "not found" | "error";
  jobs: number;
  remote: number; // jobs whose location or workplace says remote
  error?: string;
};

export function boardUrl(platform: Platform, slug: string): string {
  const s = encodeURIComponent(slug);
  if (platform === "greenhouse") return `https://boards-api.greenhouse.io/v1/boards/${s}/jobs?content=true`;
  if (platform === "lever") return `https://api.lever.co/v0/postings/${s}?mode=json`;
  return `https://api.ashbyhq.com/posting-api/job-board/${s}?includeCompensation=true`;
}

export function boardJobs(platform: Platform, slug: string, body: unknown): Job[] {
  if (platform === "greenhouse") return ((body as { jobs?: GreenhouseJob[] }).jobs ?? []).map(greenhouseToJob);
  if (platform === "lever") return Array.isArray(body) ? (body as LeverJob[]).map((r) => leverToJob(r, slug)) : [];
  return ((body as { jobs?: AshbyJob[] }).jobs ?? []).map((r) => ashbyToJob(r, slug));
}

const isRemote = (j: Job) => j.workplace === "remote" || /\bremote\b/i.test(j.locationText);

export async function checkBoard(
  platform: Platform,
  slug: string,
  get: (url: string) => Promise<unknown> = getJson,
): Promise<BoardCheck> {
  try {
    const jobs = boardJobs(platform, slug, await get(boardUrl(platform, slug)));
    const remote = jobs.filter(isRemote).length;
    return { slug, platform, status: jobs.length > 0 ? "jobs" : "empty", jobs: jobs.length, remote };
  } catch (err) {
    const message = (err as Error).message;
    if (/^HTTP 404\b/.test(message)) return { slug, platform, status: "not found", jobs: 0, remote: 0 };
    return { slug, platform, status: "error", jobs: 0, remote: 0, error: message };
  }
}

// Every slug on every platform. Results come back in slug order, then platform order.
export async function checkBoards(
  slugs: string[],
  get: (url: string) => Promise<unknown> = getJson,
): Promise<BoardCheck[]> {
  const perPlatform = await Promise.all(
    PLATFORMS.map(async (platform) => {
      const results: BoardCheck[] = [];
      for (const slug of slugs) results.push(await checkBoard(platform, slug, get));
      return results;
    }),
  );
  return slugs.flatMap((_, i) => perPlatform.map((results) => results[i]!));
}

// Terminal report: one line per slug, then a ready-to-paste config block.
export function formatBoardReport(results: BoardCheck[]): string {
  const lines: string[] = [];
  const slugs = [...new Set(results.map((r) => r.slug))];
  for (const slug of slugs) {
    const mine = results.filter((r) => r.slug === slug);
    const hits = mine.filter((r) => r.status === "jobs");
    const errors = mine.filter((r) => r.status === "error");
    const found = hits.map((r) => `${r.platform} (${r.jobs} jobs, ${r.remote} remote)`);
    const empty = mine.filter((r) => r.status === "empty").map((r) => `${r.platform} (board exists, 0 jobs)`);
    const what = [...found, ...empty, ...errors.map((r) => `${r.platform} ERROR ${r.error}`)];
    lines.push(`  ${hits.length > 0 ? "OK  " : "--  "}${slug.padEnd(16)} ${what.length > 0 ? what.join(", ") : "not found"}`);
  }
  lines.push("", "Slugs that return jobs, per platform (for config.companies):");
  for (const platform of PLATFORMS) {
    const ok = results.filter((r) => r.platform === platform && r.status === "jobs").map((r) => `"${r.slug}"`);
    lines.push(`  ${platform}: [${ok.join(", ")}]`);
  }
  return lines.join("\n");
}
