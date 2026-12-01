// Settings you are expected to edit. Filter keywords live in rules.ts.
import type { SourceName } from "./types.ts";

export const config = {
  // Sent with every request so API owners can see who is calling.
  userAgent: "job-scout-cli/0.1 (personal job search; https://github.com/rigon-stack/job-scout)",

  // Re-use a saved API response for this long before fetching again.
  cacheTtlMs: 60 * 60 * 1000,

  // Pause between calls to the same host (ATS boards, Himalayas pages).
  delayMs: 1000,
  // On HTTP 429 (too many requests): wait the server's Retry-After (or
  // retryWaitMs when it sends none), at most retryMaxWaitMs, then retry once.
  retryWaitMs: 10_000,
  retryMaxWaitMs: 60_000,

  // Job-site postings older than this are dropped.
  maxAgeDays: 30,
  // Company boards only return postings that are still open, but their date is
  // the ORIGINAL publish date, so they get a longer limit. Anything older is
  // most likely stale or an "evergreen" posting that is always up.
  boardSources: ["Greenhouse", "Lever", "Ashby"] as SourceName[],
  boardMaxAgeDays: 90,

  // Level filter: postings that REQUIRE this many years or more are dropped
  // (the lower bound of a range counts; preferred years never count). Kept
  // postings requiring levelStretchFromYears or more are marked "Check" with
  // the note "stretch: asks N years".
  levelDropFromYears: 3,
  levelStretchFromYears: 1.5,

  // Remotive: one search per term, one call per term per run.
  // Remotive asks for max ~4 calls a day in total, so with 4 terms each
  // response is kept for 24 hours, even when you run with --refresh.
  // Don't add a 5th term.
  remotiveSearches: ["typescript", "react", "node", "full stack"],
  remotiveMinCacheMs: 24 * 60 * 60 * 1000,

  // Himalayas returns max 20 jobs per page; each query is paged up to
  // himalayasMaxPerQuery jobs (5 pages). country=XK makes Himalayas return
  // only jobs open to Kosovo.
  himalayasQueries: [
    "typescript",
    "react",
    "node",
    "full stack",
    "software engineer",
    "javascript",
    "next.js",
    "ai engineer",
    "product engineer",
    "backend",
  ],
  himalayasCountry: "XK",
  himalayasMaxPerQuery: 100,

  // Jobicy: engineering jobs from the last 7 days, up to jobicyMaxPages pages
  // of 100. Their terms ask for at most one pass an hour, so responses are
  // kept for an hour even with --refresh.
  jobicyIndustry: "engineering",
  jobicyMaxPages: 3,
  jobicyMinCacheMs: 60 * 60 * 1000,

  // Company job boards. To add a company, put its slug in its platform's list.
  // The slug is the part of the board URL after the host:
  //   jobs.ashbyhq.com/posthog         -> ashby: "posthog"
  //   job-boards.greenhouse.io/vercel  -> greenhouse: "vercel"
  //   jobs.lever.co/spotify            -> lever: "spotify"
  // Not sure of the platform, or whether a slug works? Run
  //   npm start -- --check-boards <slug> <slug> ...
  // It tries each slug on all three platforms and reports which return jobs.
  // Checked 2026-11-30. Not added: "remote" (Greenhouse board is General
  // Assembly, not Remote.com), "neon" (Lever: a Brazilian bank; Ashby: a game
  // payments company, not Neon Postgres). No board on any of the three for cal,
  // mistral, huggingface, trigger, dub, pitch, hotjar, doist, automattic; empty
  // Ashby boards: raycast, langfuse, deel.
  companies: {
    greenhouse: ["vercel", "gitlab"] as string[],
    lever: ["spotify"] as string[],
    ashby: [
      "linear",
      "supabase",
      "posthog",
      "resend",
      "n8n",
      "livekit",
      "elevenlabs",
      "clerk",
      "railway",
      "render",
      "inngest",
      "deepgram",
      "synthesia",
      "oyster",
      "gitbook",
      "buffer",
    ] as string[],
  },
};
