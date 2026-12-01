// Command-line flags other than --refresh.

// Reads `--check-boards [slug ...]`. Returns null when the flag is absent, the
// slugs after it otherwise (up to the next `--` flag), or `fallback` when no
// slug is given. Slugs are lower-cased and de-duplicated.
export function parseCheckBoards(argv: string[], fallback: string[]): string[] | null {
  const i = argv.indexOf("--check-boards");
  if (i === -1) return null;
  const slugs: string[] = [];
  for (const arg of argv.slice(i + 1)) {
    if (arg.startsWith("--")) break;
    slugs.push(...arg.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  }
  for (const slug of slugs) {
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(slug)) throw new Error(`--check-boards: "${slug}" is not a board slug`);
  }
  return slugs.length > 0 ? [...new Set(slugs)] : [...new Set(fallback)];
}

// Reads `--max-age <days>` (or `--max-age=<days>`). Returns `fallback` when the
// flag is absent and throws with a readable message on a bad value.
export function parseMaxAge(argv: string[], fallback: number): number {
  const i = argv.findIndex((a) => a === "--max-age" || a.startsWith("--max-age="));
  if (i === -1) return fallback;

  const arg = argv[i]!;
  const value = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[i + 1];
  if (value === undefined || value === "" || value.startsWith("--")) {
    throw new Error("--max-age needs a number of days, e.g. --max-age 14");
  }
  if (!/^\d+$/.test(value) || Number(value) < 1) {
    throw new Error(`--max-age must be a whole number of days, 1 or more (got "${value}")`);
  }
  return Number(value);
}
