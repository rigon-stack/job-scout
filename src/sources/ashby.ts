import { getJsonCached } from "../http.ts";
import { parseDate, slugToName } from "../text.ts";
import type { Job, Workplace } from "../types.ts";

// Fields as seen in samples/ashby.json (from npm run samples; not in git) (board "linear", ?includeCompensation=true).
export type AshbyJob = {
  id: string;
  title: string;
  department: string;
  team: string;
  employmentType: string; // "FullTime", "Contract", "PartTime", "Intern", ...
  location: string; // "Europe", "Remote (EMEA)", "London", ...
  secondaryLocations: Array<{ location: string }>;
  publishedAt: string; // ISO
  isRemote: boolean;
  workplaceType: string; // "Remote" | "Hybrid" | "OnSite"
  jobUrl: string;
  applyUrl: string;
  descriptionPlain: string;
  compensation?: { compensationTierSummary: string | null };
};

type AshbyResponse = { apiVersion: string; jobs: AshbyJob[] };

const WORKPLACE: Record<string, Workplace> = { Remote: "remote", Hybrid: "hybrid", OnSite: "onsite" };

export function ashbyToJob(r: AshbyJob, slug: string): Job {
  return {
    source: "Ashby",
    company: slugToName(slug), // the API response has no company name
    title: r.title.trim(),
    url: r.jobUrl,
    postedAt: parseDate(r.publishedAt),
    locationText: [r.location, ...r.secondaryLocations.map((l) => l.location)].join(", "),
    description: r.descriptionPlain,
    salary: r.compensation?.compensationTierSummary ?? null,
    employmentType: r.employmentType,
    workplace: WORKPLACE[r.workplaceType] ?? (r.isRemote ? "remote" : "unknown"),
    tags: [r.department, r.team].filter(Boolean),
    sourceSeniority: [],
  };
}

export async function fetchAshby(slug: string, refresh: boolean): Promise<Job[]> {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`;
  const body = await getJsonCached(`ashby-${slug}`, url, refresh);
  return (body as AshbyResponse).jobs.map((r) => ashbyToJob(r, slug));
}
