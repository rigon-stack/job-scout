import { getJsonCached } from "../http.ts";
import { htmlToText, parseDate } from "../text.ts";
import type { Job } from "../types.ts";

// Fields as seen in samples/greenhouse.json (from npm run samples; not in git) (board "vercel").
export type GreenhouseJob = {
  id: number;
  title: string;
  company_name: string;
  absolute_url: string;
  location: { name: string }; // "Remote - United States", "Hybrid - London", ...
  first_published: string; // ISO
  updated_at: string; // ISO
  content: string; // HTML that is itself HTML-escaped (&lt;p&gt;)
  departments: Array<{ id: number; name: string }>;
  metadata: Array<{ name: string; value: unknown }>;
};

type GreenhouseResponse = { jobs: GreenhouseJob[] };

export function greenhouseToJob(r: GreenhouseJob): Job {
  return {
    source: "Greenhouse",
    company: r.company_name.trim(),
    title: r.title.trim(),
    url: r.absolute_url,
    postedAt: parseDate(r.first_published),
    locationText: r.location.name,
    description: htmlToText(r.content),
    salary: null, // Greenhouse has no salary field; pay is sometimes in the text
    employmentType: "", // not a standard field
    workplace: "unknown", // only in the location text ("Remote - ...", "Hybrid - ...")
    tags: r.departments.map((d) => d.name),
    sourceSeniority: [],
  };
}

export async function fetchGreenhouse(slug: string, refresh: boolean): Promise<Job[]> {
  const url = `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`;
  const body = await getJsonCached(`greenhouse-${slug}`, url, refresh);
  return (body as GreenhouseResponse).jobs.map(greenhouseToJob);
}
