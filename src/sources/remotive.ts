import { config } from "../config.ts";
import { getJsonCached } from "../http.ts";
import { htmlToText, parseDate } from "../text.ts";
import type { Job } from "../types.ts";

// Fields as seen in samples/remotive.json (from npm run samples; not in git).
// Terms: link back to the Remotive URL and credit Remotive; max ~4 calls/day.
export type RemotiveJob = {
  id: number;
  url: string;
  title: string;
  company_name: string;
  category: string;
  tags: string[];
  job_type: string; // "full_time" | "contract" | "part_time" | "freelance" | ...
  publication_date: string; // "2026-09-30T13:15:26" (no timezone, UTC)
  candidate_required_location: string; // "Worldwide", "Europe", "USA, Canada", ...
  salary: string; // free text, "" when missing
  description: string; // HTML
};

type RemotiveResponse = { jobs: RemotiveJob[] };

export function remotiveToJob(r: RemotiveJob): Job {
  return {
    source: "Remotive",
    company: r.company_name.trim(),
    title: r.title.trim(),
    url: r.url,
    postedAt: parseDate(r.publication_date),
    locationText: r.candidate_required_location,
    description: htmlToText(r.description),
    salary: r.salary.trim() || null,
    employmentType: r.job_type,
    workplace: "remote", // Remotive only lists remote jobs
    tags: r.tags.map((t) => t.trim()),
    sourceSeniority: [],
  };
}

// One search, e.g. term "full stack" -> ?search=full%20stack.
// Results from different terms overlap; the pipeline's dedupe removes repeats.
export async function fetchRemotive(term: string, refresh: boolean): Promise<Job[]> {
  const url = `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(term)}`;
  const cacheKey = `remotive-${term.replace(/\W+/g, "-")}`;
  const body = await getJsonCached(cacheKey, url, refresh, config.remotiveMinCacheMs);
  return (body as RemotiveResponse).jobs.map(remotiveToJob);
}
