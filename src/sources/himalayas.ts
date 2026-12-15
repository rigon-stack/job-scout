import { config } from "../config.ts";
import { getJsonCached } from "../http.ts";
import { formatSalaryRange, htmlToText, parseDate } from "../text.ts";
import type { Job } from "../types.ts";

// Fields as seen in samples/himalayas.json (from npm run samples; not in git) (search endpoint, max 20 per call).
// Note: the docs say `timezoneRestriction`, the API actually returns `timezoneRestrictions`.
// Terms: link back to the Himalayas URL and mention Himalayas as the source.
export type HimalayasJob = {
  title: string;
  excerpt: string;
  companyName: string;
  companySlug: string;
  employmentType: string; // "Full Time" | "Contractor" | ...
  minSalary: number | null;
  maxSalary: number | null;
  currency: string | null;
  salaryPeriod: string; // "annual"
  seniority: string[]; // ["Mid-level"], ["Senior"], ...
  locationRestrictions: string[]; // [] means no restriction (worldwide)
  timezoneRestrictions: number[];
  categories: string[];
  description: string; // HTML
  pubDate: number; // unix seconds
  expiryDate: number;
  applicationLink: string; // Himalayas page for the job
  guid: string;
};

type HimalayasResponse = { jobs: HimalayasJob[]; totalCount: number };

export function himalayasToJob(r: HimalayasJob): Job {
  return {
    source: "Himalayas",
    company: r.companyName.trim(),
    title: r.title.trim(),
    url: r.applicationLink,
    postedAt: parseDate(r.pubDate),
    locationText: r.locationRestrictions.length === 0 ? "Worldwide" : r.locationRestrictions.join(", "),
    description: htmlToText(r.description),
    salary: formatSalaryRange(r.minSalary, r.maxSalary, r.currency, r.salaryPeriod),
    employmentType: r.employmentType,
    workplace: "remote", // Himalayas only lists remote jobs
    tags: r.categories,
    sourceSeniority: r.seniority,
  };
}

export const HIMALAYAS_PAGE_SIZE = 20;

export function himalayasSearchUrl(query: string, page: number): string {
  const params = new URLSearchParams({ q: query, country: config.himalayasCountry, sort: "recent" });
  if (page > 1) params.set("page", String(page)); // 1-based
  return `https://himalayas.app/jobs/api/search?${params}`;
}

// One search, paged until `maxJobs` jobs, a short page, or totalCount is
// reached. Each page is one request (spaced by config.delayMs, see http.ts).
export async function fetchHimalayas(
  query: string,
  refresh: boolean,
  maxJobs = config.himalayasMaxPerQuery,
  get: typeof getJsonCached = getJsonCached,
): Promise<Job[]> {
  const key = `himalayas-${query.replace(/\W+/g, "-")}`;
  const jobs: HimalayasJob[] = [];
  for (let page = 1; jobs.length < maxJobs; page++) {
    const body = (await get(`${key}-p${page}`, himalayasSearchUrl(query, page), refresh)) as HimalayasResponse;
    jobs.push(...body.jobs);
    if (body.jobs.length < HIMALAYAS_PAGE_SIZE || page * HIMALAYAS_PAGE_SIZE >= body.totalCount) break;
  }
  return jobs.slice(0, maxJobs).map(himalayasToJob);
}
