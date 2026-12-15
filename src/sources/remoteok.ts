import { getJsonCached } from "../http.ts";
import { formatSalaryRange, htmlToText, parseDate } from "../text.ts";
import type { Job } from "../types.ts";

// Fields as seen in samples/remoteok.json (from npm run samples; not in git).
// Terms: link back to the Remote OK URL and mention Remote OK as the source.
export type RemoteOkJob = {
  id: string;
  slug: string;
  epoch: number; // unix seconds
  date: string; // ISO, "2026-09-30T18:24:42+00:00"
  company: string;
  position: string; // the job title
  tags: string[];
  description: string; // HTML
  location: string; // often "" or a city
  salary_min: number; // 0 when missing
  salary_max: number;
  url: string;
  apply_url: string;
};

// The first array element is a legal notice, not a job.
type RemoteOkLegal = { legal: string; last_updated: number };
type RemoteOkResponse = Array<RemoteOkJob | RemoteOkLegal>;

export function remoteOkToJob(r: RemoteOkJob): Job {
  return {
    source: "Remote OK",
    company: r.company.trim(),
    title: r.position.trim(),
    url: r.url,
    postedAt: parseDate(r.date),
    locationText: r.location.trim(),
    description: htmlToText(r.description),
    salary: formatSalaryRange(r.salary_min, r.salary_max, "USD", "year"),
    employmentType: "", // not provided
    workplace: "remote", // Remote OK only lists remote jobs
    tags: r.tags,
    sourceSeniority: [],
  };
}

export async function fetchRemoteOk(refresh: boolean): Promise<Job[]> {
  const body = await getJsonCached("remoteok", "https://remoteok.com/api", refresh);
  return (body as RemoteOkResponse)
    .filter((item): item is RemoteOkJob => "position" in item)
    .map(remoteOkToJob);
}
