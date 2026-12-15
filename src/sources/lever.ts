import { getJsonCached } from "../http.ts";
import { formatSalaryRange, htmlToText, parseDate, slugToName } from "../text.ts";
import type { Job, Workplace } from "../types.ts";

// Fields as seen in samples/lever.json (from npm run samples; not in git) (board "spotify").
export type LeverJob = {
  id: string;
  text: string; // the job title
  hostedUrl: string;
  applyUrl: string;
  createdAt: number; // unix milliseconds
  categories: {
    commitment?: string; // "Permanent", "Full Time Contractor", "Internship", ...
    department?: string;
    team?: string;
    location?: string;
    allLocations?: string[];
  };
  workplaceType: string; // "remote" | "hybrid" | "onsite" (seen); docs also allow "unspecified"
  country?: string;
  descriptionPlain: string;
  additionalPlain: string;
  lists: Array<{ text: string; content: string }>; // content is HTML
  // Not present in the spotify sample; shape taken from Lever's docs.
  salaryRange?: { min: number; max: number; currency: string; interval: string } | null;
};

type LeverResponse = LeverJob[];

const WORKPLACE: Record<string, Workplace> = { remote: "remote", hybrid: "hybrid", onsite: "onsite" };

export function leverToJob(r: LeverJob, slug: string): Job {
  const listsText = r.lists.map((l) => `${l.text}\n${htmlToText(l.content)}`).join("\n");
  const sr = r.salaryRange;
  // Add the country code ("New York, NY (US)") so the US/UK rules can see it.
  const places = (r.categories.allLocations ?? [r.categories.location ?? ""]).join(", ");
  const locationText = r.country ? `${places} (${r.country})` : places;
  return {
    source: "Lever",
    company: slugToName(slug), // the API response has no company name
    title: r.text.trim(),
    url: r.hostedUrl,
    postedAt: parseDate(r.createdAt, "ms"),
    locationText,
    description: [r.descriptionPlain, listsText, r.additionalPlain].join("\n").trim(),
    salary: sr ? formatSalaryRange(sr.min, sr.max, sr.currency, sr.interval) : null,
    employmentType: r.categories.commitment ?? "",
    workplace: WORKPLACE[r.workplaceType] ?? "unknown",
    tags: [r.categories.department, r.categories.team].filter((t): t is string => Boolean(t)),
    sourceSeniority: [],
  };
}

export async function fetchLever(slug: string, refresh: boolean): Promise<Job[]> {
  const url = `https://api.lever.co/v0/postings/${slug}?mode=json`;
  const body = await getJsonCached(`lever-${slug}`, url, refresh);
  return (body as LeverResponse).map((r) => leverToJob(r, slug));
}
