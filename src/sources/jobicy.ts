import { config } from "../config.ts";
import { getJsonCached } from "../http.ts";
import { formatSalaryRange, htmlToText, parseDate } from "../text.ts";
import type { Job } from "../types.ts";

// Fields as seen in samples/jobicy.json (from npm run samples; not in git) (GET https://jobicy.com/api/jobs).
// Docs: https://jobicy.com/jobs-rss-feed. Free, no key or account. Terms:
// credit Jobicy and keep its listing URL as the link; no automated pass more
// often than once an hour; on 429 follow Retry-After. Only the last 7 days.
export type JobicyJob = {
  id: number;
  url: string; // Jobicy listing page
  jobSlug: string;
  jobTitle: string;
  companyName: string;
  companyLogo: string;
  jobIndustry: string[]; // ["Software Engineering"]
  jobType: string[]; // ["Full-Time"], ["Contract"], ...
  jobGeo: string; // "USA", "Europe", "Canada,  USA", "Anywhere", ...
  jobLevel: string; // "Senior" | "Director" | "Any" | ...
  jobExcerpt: string;
  jobDescription: string; // HTML
  pubDate: string; // ISO with offset
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: string; // "yearly", "hourly", ...
};

type JobicyResponse = { jobs: JobicyJob[]; nextCursor?: string | null; hasMore?: boolean };

export function jobicyToJob(r: JobicyJob): Job {
  return {
    source: "Jobicy",
    company: r.companyName.trim(),
    title: r.jobTitle.trim(),
    url: r.url,
    postedAt: parseDate(r.pubDate),
    // "Canada,  USA" -> "Canada, USA"
    locationText: r.jobGeo.replace(/\s+/g, " ").trim(),
    description: htmlToText(r.jobDescription),
    salary: formatSalaryRange(r.salaryMin, r.salaryMax, r.salaryCurrency, r.salaryPeriod),
    employmentType: r.jobType.join(", "),
    workplace: "remote", // Jobicy only lists remote jobs
    tags: r.jobIndustry,
    // "Any" says nothing; "Senior"/"Director" feed the Level rules like a
    // Himalayas label does.
    sourceSeniority: /^any$/i.test(r.jobLevel.trim()) || r.jobLevel.trim() === "" ? [] : [r.jobLevel.trim()],
  };
}

export function jobicyUrl(cursor: string | null): string {
  const params = new URLSearchParams({ count: "100", industry: config.jobicyIndustry });
  if (cursor) params.set("cursor", cursor);
  return `https://jobicy.com/api/jobs?${params}`;
}

// One pass over the feed: follows nextCursor up to config.jobicyMaxPages pages.
// Kept for an hour even with --refresh (their limit: one pass an hour).
export async function fetchJobicy(
  refresh: boolean,
  maxPages = config.jobicyMaxPages,
  get: typeof getJsonCached = getJsonCached,
): Promise<Job[]> {
  const jobs: JobicyJob[] = [];
  let cursor: string | null = null;
  for (let page = 1; page <= maxPages; page++) {
    const body = (await get(`jobicy-p${page}`, jobicyUrl(cursor), refresh, config.jobicyMinCacheMs)) as JobicyResponse;
    jobs.push(...body.jobs);
    cursor = body.nextCursor ?? null;
    if (!cursor || body.hasMore === false) break;
  }
  return jobs.map(jobicyToJob);
}
