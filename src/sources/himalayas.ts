import { config } from "../config.ts";
import { getJsonCached } from "../http.ts";
import { formatSalaryRange, htmlToText, parseDate } from "../text.ts";
import type { Job } from "../types.ts";

// Fields as seen in samples/himalayas.json (search endpoint, max 20 per call).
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

export async function fetchHimalayas(query: string, refresh: boolean): Promise<Job[]> {
  const params = new URLSearchParams({ q: query, country: config.himalayasCountry, sort: "recent" });
  const url = `https://himalayas.app/jobs/api/search?${params}`;
  const body = await getJsonCached(`himalayas-${query}`, url, refresh);
  return (body as HimalayasResponse).jobs.map(himalayasToJob);
}
