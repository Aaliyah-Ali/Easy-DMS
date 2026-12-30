import postgres from "https://deno.land/x/postgresjs@v3.4.5/mod.js";

// Built-in Supabase DB connection (TLS pre-configured inside Edge Runtime).
// `prepare: false` is required for PgBouncer / Transaction pool mode.
const dbUrl = Deno.env.get("SUPABASE_DB_URL") || "";
if (!dbUrl) {
  throw new Error("SUPABASE_DB_URL is not configured.");
}

export const sql = postgres(dbUrl, {
  prepare: false,
  max: 3,
  idle_timeout: 20,
});

export class ApiError extends Error {
  status: number;
  body: Record<string, unknown>;
  constructor(status: number, detail: string | Record<string, unknown>) {
    super(typeof detail === "string" ? detail : JSON.stringify(detail));
    this.status = status;
    this.body = typeof detail === "string" ? { detail } : detail;
  }
}

export function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    ...extraHeaders,
  });
  return new Response(JSON.stringify(data), { status, headers });
}

export function toNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function parsePosInt(raw: unknown, fieldName: string): number {
  if (typeof raw === "boolean" || raw === null || raw === undefined) {
    throw new ApiError(400, { [fieldName]: `Enter a valid positive integer for ${fieldName}.` });
  }
  const s = String(raw).trim();
  if (!/^\d+$/.test(s)) {
    throw new ApiError(400, { [fieldName]: `Enter a valid positive integer for ${fieldName}.` });
  }
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new ApiError(400, { [fieldName]: `Enter a valid positive integer for ${fieldName}.` });
  }
  return n;
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysISO(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function dateStr(val: unknown): string {
  if (!val) return "";
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

export function tsStr(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export function moneyStr(val: number): string {
  return (Math.round((Number.isFinite(val) ? val : 0) * 100) / 100).toFixed(2);
}

export function parseJsonBody(req: Request): Promise<Record<string, unknown>> {
  return req
    .text()
    .then((txt) => {
      if (!txt.trim()) return {};
      try {
        const parsed = JSON.parse(txt);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};
      } catch {
        throw new ApiError(400, "Invalid JSON payload.");
      }
    });
}
