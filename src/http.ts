import { mkdir, readFile, writeFile } from "node:fs/promises";
import { config } from "./config.ts";

const CACHE_DIR = new URL("../cache/", import.meta.url);

type CacheEntry = { fetchedAt: number; url: string; body: unknown };

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// When we last called each host, so calls to the same host are spaced out
// by at least config.delayMs (e.g. several Greenhouse boards in a row).
const lastCallAt = new Map<string, number>();

async function waitForHost(host: string): Promise<void> {
  const last = lastCallAt.get(host);
  if (last !== undefined) {
    const wait = config.delayMs - (Date.now() - last);
    if (wait > 0) await sleep(wait);
  }
  lastCallAt.set(host, Date.now());
}

// Plain GET that returns parsed JSON, with a clear User-Agent.
// Gives up after 30 seconds so one slow server can't hang the whole run.
export async function getJson(url: string): Promise<unknown> {
  await waitForHost(new URL(url).host);
  const res = await fetch(url, {
    headers: { "User-Agent": config.userAgent, Accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

// Like getJson, but re-uses a response saved in cache/<key>.json:
// - younger than config.cacheTtlMs: re-used, unless `refresh` is true
// - younger than `minAgeMs`: ALWAYS re-used, even with `refresh`
//   (for APIs that ask for few calls per day, like Remotive)
export async function getJsonCached(key: string, url: string, refresh: boolean, minAgeMs = 0): Promise<unknown> {
  const file = new URL(`${key}.json`, CACHE_DIR);

  try {
    const entry = JSON.parse(await readFile(file, "utf8")) as CacheEntry;
    const age = Date.now() - entry.fetchedAt;
    if (entry.url === url && (age < minAgeMs || (!refresh && age < config.cacheTtlMs))) return entry.body;
  } catch {
    // No cache file yet (or unreadable): fall through and fetch.
  }

  const body = await getJson(url);
  const entry: CacheEntry = { fetchedAt: Date.now(), url, body };
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(file, JSON.stringify(entry));
  return body;
}
