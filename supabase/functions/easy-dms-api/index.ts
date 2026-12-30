import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { ApiError, jsonResponse, sql } from "./db.ts";
import { handleAuthRoute } from "./routes_auth.ts";
import { handleDmsRoute } from "./routes_dms.ts";

function normalizeApiPath(pathname: string): string {
  // Handle both Supabase direct URL (/easy-dms-api/api/...) and Netlify proxied URL (/api/...)
  let p = pathname.replace(/^\/functions\/v1\/easy-dms-api/, "").replace(/^\/easy-dms-api/, "");
  if (p.startsWith("/api/")) p = p.slice(4);
  else if (p === "/api") p = "/";
  p = p.replace(/\/+$/, "");
  return p || "/";
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const path = normalizeApiPath(url.pathname);

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  try {
    if (path === "/health" && req.method === "GET") {
      await sql`SELECT 1`;
      return jsonResponse({ status: "ok", database: "connected", runtime: "supabase-edge" });
    }

    const authRes = await handleAuthRoute(req, path);
    if (authRes) return authRes;

    const dmsRes = await handleDmsRoute(req, path, url);
    if (dmsRes) return dmsRes;

    return jsonResponse({ detail: `Endpoint not found: ${req.method} ${path}` }, 404);
  } catch (err) {
    if (err instanceof ApiError) {
      return jsonResponse(err.body, err.status);
    }
    console.error("Unhandled Easy DMS Edge API error:", err);
    return jsonResponse({ detail: "Internal server error." }, 500);
  }
});
