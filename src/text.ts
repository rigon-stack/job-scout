// Small text helpers shared by the source adapters.

const NAMED_ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  amp: "&",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match; // bad codes stay as-is
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

// Turns an HTML description into readable plain text.
// Greenhouse escapes its HTML (&lt;p&gt;), so we decode once before stripping tags.
export function htmlToText(html: string): string {
  let s = html;
  if (/&lt;\/?[a-z]/i.test(s)) s = decodeEntities(s);
  s = s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(s)
    .replace(/[ \t ]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

// "40000, 60000, 'EUR', 'year'" -> "EUR 40,000 – 60,000 / year"
export function formatSalaryRange(
  min: number | null | undefined,
  max: number | null | undefined,
  currency?: string | null,
  period?: string | null,
): string | null {
  const parts = [min, max].filter((n): n is number => typeof n === "number" && n > 0);
  if (parts.length === 0) return null;
  const range = parts.map((n) => n.toLocaleString("en-US")).join(" – ");
  return [currency, range].filter(Boolean).join(" ") + (period ? ` / ${period}` : "");
}

// "posthog" -> "Posthog". Lever and Ashby responses don't include the company name.
export function slugToName(slug: string): string {
  return slug
    .split(/[-_]/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// Builds a Date from an API value, or null if it can't be parsed.
// Numbers are unix SECONDS unless `unit` says milliseconds. Strings without a
// timezone (Remotive: "2026-09-30T13:15:26") are treated as UTC.
export function parseDate(value: string | number | null | undefined, unit: "s" | "ms" = "s"): Date | null {
  if (value === null || value === undefined || value === "") return null;
  let d: Date;
  if (typeof value === "number") d = new Date(unit === "s" ? value * 1000 : value);
  else d = new Date(/T.*([zZ]|[+-]\d\d:?\d\d)$/.test(value) || !value.includes("T") ? value : `${value}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Calendar days between a date and now in local time (0 = today,
// 1 = yesterday even if only 2 hours ago), or null if there's no date.
export function daysAgo(date: Date | null, now: Date): number | null {
  if (!date) return null;
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.max(0, Math.round((midnight(now) - midnight(date)) / 86_400_000)); // round: DST days aren't 24h
}

// Local date as YYYY-MM-DD (used for file names and Notes).
export function formatDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
