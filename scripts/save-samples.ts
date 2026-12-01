// Saves one real response per source into samples/, so the TypeScript types in
// src/sources/ can be checked against what the APIs actually return.
// Run: npm run samples
import { mkdir, writeFile } from "node:fs/promises";
import { config } from "../src/config.ts";
import { getJson } from "../src/http.ts";
import { jobicyUrl } from "../src/sources/jobicy.ts";

const { greenhouse, lever, ashby } = config.companies;

const samples: Array<[name: string, url: string]> = [
  ["remotive", `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(config.remotiveSearches[0] ?? "")}`],
  ["remoteok", "https://remoteok.com/api"],
  [
    "himalayas",
    `https://himalayas.app/jobs/api/search?q=${config.himalayasQueries[0]}&country=${config.himalayasCountry}&sort=recent`,
  ],
  ["arbeitnow", "https://www.arbeitnow.com/api/job-board-api"],
  ["greenhouse", `https://boards-api.greenhouse.io/v1/boards/${greenhouse[0]}/jobs?content=true`],
  ["lever", `https://api.lever.co/v0/postings/${lever[0]}?mode=json`],
  ["ashby", `https://api.ashbyhq.com/posting-api/job-board/${ashby[0]}?includeCompensation=true`],
  ["jobicy", jobicyUrl(null)],
  ["workingnomads", "https://www.workingnomads.com/api/exposed_jobs/"],
];

const dir = new URL("../samples/", import.meta.url);
await mkdir(dir, { recursive: true });

for (const [name, url] of samples) {
  try {
    const body = await getJson(url);
    await writeFile(new URL(`${name}.json`, dir), JSON.stringify(body, null, 2));
    console.log(`saved samples/${name}.json`);
  } catch (err) {
    console.error(`failed ${name}: ${(err as Error).message}`);
  }
}
