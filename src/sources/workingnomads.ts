import { getJsonCached } from "../http.ts";
import { htmlToText, parseDate } from "../text.ts";
import type { Job } from "../types.ts";

// Fields as seen in samples/workingnomads.json (from npm run samples; not in git). The endpoint is the "API" link
// in the Working Nomads site footer: no key or account. Their terms
// (workingnomads.com/terms-and-conditions) only forbid commercial use and
// building a competing service, so a personal job search is fine. One call per
// run (it returns the latest ~40 jobs of every category); link back to them.
export type WorkingNomadsJob = {
  url: string; // Working Nomads page that redirects to the job
  title: string;
  description: string; // HTML
  company_name: string;
  category_name: string; // "Development", "Design", "Sales", ...
  tags: string; // comma-separated: "back-end,python,golang"
  location: string; // "Europe", "USA only", "Anywhere in the world", ...
  pub_date: string; // ISO with offset
};

export function workingNomadsToJob(r: WorkingNomadsJob): Job {
  return {
    source: "Working Nomads",
    company: r.company_name.trim(),
    title: r.title.trim(),
    url: r.url,
    postedAt: parseDate(r.pub_date),
    locationText: r.location.trim(),
    description: htmlToText(r.description),
    salary: null, // not a field; pay is sometimes in the text
    employmentType: "", // not a field
    workplace: "remote", // Working Nomads only lists remote jobs
    tags: [r.category_name, ...r.tags.split(",")].map((t) => t.trim()).filter(Boolean),
    sourceSeniority: [],
  };
}

export async function fetchWorkingNomads(refresh: boolean): Promise<Job[]> {
  const body = await getJsonCached("workingnomads", "https://www.workingnomads.com/api/exposed_jobs/", refresh);
  return (body as WorkingNomadsJob[]).map(workingNomadsToJob);
}
