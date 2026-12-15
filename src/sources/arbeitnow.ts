import { getJsonCached } from "../http.ts";
import { htmlToText, parseDate } from "../text.ts";
import type { Job } from "../types.ts";

// Fields as seen in samples/arbeitnow.json (from npm run samples; not in git) (page 1 only; mostly German jobs).
// Terms: free public API, please link back to Arbeitnow.
export type ArbeitnowJob = {
  slug: string;
  company_name: string;
  title: string;
  description: string; // HTML
  remote: boolean; // false means on-site/hybrid
  url: string; // usually the Arbeitnow page, sometimes the company's own site
  tags: string[];
  job_types: string[]; // free text: "Full-time", "Contract", "berufseinstieg", ...
  location: string; // city, "Remote", ...
  created_at: number; // unix seconds
};

type ArbeitnowResponse = { data: ArbeitnowJob[] };

export function arbeitnowToJob(r: ArbeitnowJob): Job {
  return {
    source: "Arbeitnow",
    company: r.company_name.trim(),
    title: r.title.trim(),
    url: r.url,
    postedAt: parseDate(r.created_at),
    locationText: r.location.trim(),
    description: htmlToText(r.description),
    salary: null, // not provided
    employmentType: r.job_types.join(", "),
    workplace: r.remote ? "remote" : "onsite",
    tags: r.tags,
    sourceSeniority: [],
  };
}

export async function fetchArbeitnow(refresh: boolean): Promise<Job[]> {
  const body = await getJsonCached("arbeitnow", "https://www.arbeitnow.com/api/job-board-api", refresh);
  return (body as ArbeitnowResponse).data.map(arbeitnowToJob);
}
