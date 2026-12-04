// Still-open check: requests each kept posting's URL once and says whether it
// is still open. Never drops anything; the result is shown in the review and
// the CSV.
//   open    -> 2xx and no closed phrase in the page text
//   closed  -> 404/410, or a closed phrase (config.openCheck.closedPhrases)
//   unknown -> timeout or network error, 403/429/other status, a redirect to
//              a generic careers page, or a JS-only page with no readable text
import { config } from "./config.ts";
import { normaliseUrl } from "./pipeline.ts";
import { htmlToText } from "./text.ts";
import type { ClassifiedJob, OpenResult } from "./types.ts";

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export type OpenCheckOptions = {
  fetchFn?: FetchFn;
  timeoutMs?: number;
  concurrency?: number;
  hostDelayMs?: number;
  userAgent?: string;
  minTextLength?: number;
  closedPhrases?: string[];
};

const defaults = (o: OpenCheckOptions): Required<OpenCheckOptions> => ({
  fetchFn: o.fetchFn ?? ((url, init) => fetch(url, init)),
  timeoutMs: o.timeoutMs ?? config.openCheck.timeoutMs,
  concurrency: o.concurrency ?? config.openCheck.concurrency,
  hostDelayMs: o.hostDelayMs ?? config.openCheck.hostDelayMs,
  userAgent: o.userAgent ?? config.openCheck.userAgent,
  minTextLength: o.minTextLength ?? config.openCheck.minTextLength,
  closedPhrases: o.closedPhrases ?? config.openCheck.closedPhrases,
});

// A redirect that lands on a board's front page ("acme.com/careers",
// "job-boards.greenhouse.io/acme?error=true") instead of the posting.
export function isGenericCareersPage(original: string, final: string): boolean {
  if (!final || normaliseUrl(final) === normaliseUrl(original)) return false;
  try {
    const u = new URL(final);
    const parts = u.pathname.split("/").filter(Boolean);
    return (
      parts.length <= 1 ||
      u.searchParams.has("error") ||
      /^(careers?|jobs?|positions|openings|join(-us)?|vacancies)$/i.test(parts[parts.length - 1] ?? "")
    );
  } catch {
    return false;
  }
}

export async function checkOpen(url: string, options: OpenCheckOptions = {}): Promise<OpenResult> {
  const o = defaults(options);
  let res: Response;
  let body: string;
  try {
    res = await o.fetchFn(url, {
      headers: { "User-Agent": o.userAgent, Accept: "text/html,application/xhtml+xml" },
      redirect: "follow",
      signal: AbortSignal.timeout(o.timeoutMs),
    });
    body = res.ok ? await res.text() : "";
  } catch (err) {
    const e = err as Error;
    const timedOut = e.name === "TimeoutError" || e.name === "AbortError";
    return { status: "unknown", detail: timedOut ? `timeout after ${o.timeoutMs / 1000} s` : `error: ${e.message}` };
  }

  if (res.status === 404 || res.status === 410) return { status: "closed", detail: `HTTP ${res.status}` };
  if (!res.ok) return { status: "unknown", detail: `HTTP ${res.status}` };

  const text = htmlToText(body).toLowerCase();
  const phrase = o.closedPhrases.find((p) => text.includes(p.toLowerCase()));
  if (phrase) return { status: "closed", detail: `page says "${phrase}"` };

  if (res.redirected && isGenericCareersPage(url, res.url)) {
    return { status: "unknown", detail: `redirected to ${res.url}` };
  }
  if (text.replace(/\s+/g, " ").length < o.minTextLength) {
    return { status: "unknown", detail: "no readable text (JS-only page)" };
  }
  return { status: "open", detail: `HTTP ${res.status}` };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Checks every job's URL, `concurrency` at a time, with requests to one host
// at least `hostDelayMs` apart. Returns copies of the jobs with `open` set,
// in the same order.
export async function checkAllOpen(jobs: ClassifiedJob[], options: OpenCheckOptions = {}): Promise<ClassifiedJob[]> {
  const o = defaults(options);
  const nextSlot = new Map<string, number>(); // host -> earliest start time
  const results: ClassifiedJob[] = new Array(jobs.length);
  let next = 0;

  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      const job = jobs[i]!;
      let host = "";
      try {
        host = new URL(job.url).host;
      } catch {
        results[i] = { ...job, open: { status: "unknown", detail: "invalid URL" } };
        continue;
      }
      // Reserve this host's next slot before waiting, so workers don't collide.
      const start = Math.max(Date.now(), nextSlot.get(host) ?? 0);
      nextSlot.set(host, start + o.hostDelayMs);
      if (start > Date.now()) await sleep(start - Date.now());
      results[i] = { ...job, open: await checkOpen(job.url, o) };
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(o.concurrency, jobs.length)) }, worker));
  return results;
}
