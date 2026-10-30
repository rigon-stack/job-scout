// Settings you are expected to edit. Filter keywords live in rules.ts.
import type { SourceName } from "./types.ts";

export const config = {
  // Sent with every request so API owners can see who is calling.
  userAgent: "job-scout-cli/0.1 (personal job search; https://github.com/rigon-stack/job-scout)",

  // Re-use a saved API response for this long before fetching again.
  cacheTtlMs: 60 * 60 * 1000,

  // Pause between calls to the same host (ATS boards, Himalayas queries).
  delayMs: 1000,

  // Job-site postings older than this are dropped.
  maxAgeDays: 30,
  // Company boards only return postings that are still open, but their date is
  // the ORIGINAL publish date, so they get a longer limit. Anything older is
  // most likely stale or an "evergreen" posting that is always up.
  boardSources: ["Greenhouse", "Lever", "Ashby"] as SourceName[],
  boardMaxAgeDays: 90,

  // Remotive: one search per term, one call per term per run.
  // Remotive asks for max ~4 calls a day in total, so with 4 terms each
  // response is kept for 24 hours, even when you run with --refresh.
  remotiveSearches: ["typescript", "react", "node", "full stack"],
  remotiveMinCacheMs: 24 * 60 * 60 * 1000,

  // Himalayas returns max 20 jobs per request, so we run a few searches.
  // country=XK makes Himalayas return only jobs open to Kosovo.
  himalayasQueries: ["typescript", "react", "node"],
  himalayasCountry: "XK",

  // Company job boards. The slug is the part of the board URL after the host,
  // e.g. jobs.ashbyhq.com/posthog -> "posthog".
  companies: {
    greenhouse: ["vercel", "gitlab"],
    lever: ["spotify"],
    ashby: ["linear", "supabase", "posthog"],
  },
};
