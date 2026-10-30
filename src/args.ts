// Command-line flags other than --refresh.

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
