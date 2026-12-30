import { ApiError, sql, todayISO } from "./db.ts";

const REFRESH_COOKIE_NAME = "dms_refresh_token";
const ACCESS_TTL_SEC = 30 * 60; // 30 minutes
const REFRESH_TTL_SEC = 7 * 24 * 3600; // 7 days

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ─── Domain-separated server JWT secret (never hardcoded, never sent to clients) ───
let cachedJwtKey: CryptoKey | null = null;
async function getJwtKey(): Promise<CryptoKey> {
  if (cachedJwtKey) return cachedJwtKey;
  const explicit = Deno.env.get("DMS_JWT_SIGNING_KEY") || "";
  const baseSecret =
    explicit.length >= 32
      ? explicit
      : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_DB_URL") || "";
  if (!baseSecret) throw new Error("Missing signing secret in runtime.");
  const derived = await crypto.subtle.digest(
    "SHA-256",
    enc.encode(`easy-dms-hs256-jwt-key-v1:${baseSecret}`),
  );
  cachedJwtKey = await crypto.subtle.importKey(
    "raw",
    derived,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  return cachedJwtKey;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function passwordFingerprint(storedHash: string): Promise<string> {
  return (await sha256Hex(`pwd-fp:${storedHash}`)).slice(0, 24);
}

// ─── Password Hashing (OWASP PBKDF2-SHA256 + Django pbkdf2_sha256$ format compatible) ───
const PBKDF2_ITERATIONS = 120_000;

export async function hashPassword(plain: string): Promise<string> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const saltB64 = btoa(String.fromCharCode(...saltBytes));
  const key = await crypto.subtle.importKey("raw", enc.encode(plain), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    key,
    256,
  );
  const hashB64 = btoa(String.fromCharCode(...new Uint8Array(bits)));
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${saltB64}$${hashB64}`;
}

export async function verifyPassword(plain: string, storedHash: string): Promise<boolean> {
  if (!plain || !storedHash) return false;
  if (storedHash.startsWith("pbkdf2_sha256$")) {
    const parts = storedHash.split("$");
    if (parts.length !== 4) return false;
    const iterations = Number(parts[1]);
    if (!Number.isFinite(iterations) || iterations < 10_000) return false;
    const saltStr = atob(parts[2]);
    const saltBytes = new Uint8Array(saltStr.length);
    for (let i = 0; i < saltStr.length; i++) saltBytes[i] = saltStr.charCodeAt(i);
    const key = await crypto.subtle.importKey("raw", enc.encode(plain), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
      key,
      256,
    );
    const computed = btoa(String.fromCharCode(...new Uint8Array(bits)));
    return timingSafeEqual(computed, parts[3]);
  }
  return false;
}

export function validatePasswordStrength(password: string): string | null {
  if (!password || password.length < 8) return "Password must contain at least 8 characters.";
  if (!/[A-Z]/.test(password)) return "At least one uppercase letter is required.";
  if (!/[a-z]/.test(password)) return "At least one lowercase letter is required.";
  if (!/[0-9]/.test(password)) return "At least one number is required.";
  if (!/[^A-Za-z0-9\s]/.test(password)) return "At least one special character is required.";
  return null;
}

// ─── HS256 JWT Sign & Verify ───
export interface JwtPayload {
  user_id: number;
  company_id: number;
  token_type: "access" | "refresh";
  pwd_fp: string;
  iat: number;
  exp: number;
}

export async function signJwt(payload: Omit<JwtPayload, "iat" | "exp">, ttlSec: number): Promise<string> {
  const key = await getJwtKey();
  const now = Math.floor(Date.now() / 1000);
  const headerB64 = b64urlEncode(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const bodyB64 = b64urlEncode(enc.encode(JSON.stringify({ ...payload, iat: now, exp: now + ttlSec })));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`${headerB64}.${bodyB64}`)));
  return `${headerB64}.${bodyB64}.${b64urlEncode(sig)}`;
}

export async function verifyJwt(token: string, expectedType: "access" | "refresh"): Promise<JwtPayload> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new ApiError(401, "Invalid token format.");
  const key = await getJwtKey();
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    b64urlDecode(parts[2]),
    enc.encode(`${parts[0]}.${parts[1]}`),
  );
  if (!valid) throw new ApiError(401, "Invalid token signature.");
  let payload: JwtPayload;
  try {
    payload = JSON.parse(dec.decode(b64urlDecode(parts[1]))) as JwtPayload;
  } catch {
    throw new ApiError(401, "Invalid token payload.");
  }
  const now = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < now) throw new ApiError(401, "Token has expired.");
  if (payload.token_type !== expectedType) throw new ApiError(401, "Wrong token type.");
  return payload;
}

export async function issueTokenPair(user: { id: number; company_id: number; password_hash: string }) {
  const fp = await passwordFingerprint(user.password_hash);
  const [access, refresh] = await Promise.all([
    signJwt({ user_id: user.id, company_id: user.company_id, token_type: "access", pwd_fp: fp }, ACCESS_TTL_SEC),
    signJwt({ user_id: user.id, company_id: user.company_id, token_type: "refresh", pwd_fp: fp }, REFRESH_TTL_SEC),
  ]);
  return { access, refresh };
}

export function buildRefreshCookieHeader(refreshToken: string): string {
  return `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}; Path=/api/auth/; Max-Age=${REFRESH_TTL_SEC}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearRefreshCookieHeader(): string {
  return `${REFRESH_COOKIE_NAME}=; Path=/api/auth/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

export function readRefreshCookie(req: Request): string | null {
  const header = req.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k === REFRESH_COOKIE_NAME && v) return decodeURIComponent(v);
  }
  return null;
}

// ─── Auth User Loading, RBAC & Audit Helper ───
export interface AuthUser {
  id: number;
  company_id: number;
  name: string;
  email: string;
  phone: string;
  address: string | null;
  business_name: string | null;
  status: string;
  password_hash: string;
  role_id: number;
  role_name: string;
  role_permissions: Record<string, boolean>;
  linked_distributor_id: number | null;
  linked_retailer_id: number | null;
  company_name: string;
  company_code: string;
  company_gst_no: string;
  company_address: string | null;
  company_phone: string;
  company_invoice_prefix: string;
  company_order_prefix: string;
  company_default_credit_days: number;
  company_status: string;
}

export async function loadUserById(userId: number): Promise<AuthUser | null> {
  const rows = await sql<AuthUser[]>`
    SELECT
      u.id, u.company_id, u.name, u.email, u.phone, u.address, u.business_name,
      u.status, u.password_hash, u.role_id, u.linked_distributor_id, u.linked_retailer_id,
      r.name AS role_name, r.permissions AS role_permissions,
      c.name AS company_name, c.code AS company_code, c.gst_no AS company_gst_no,
      c.address AS company_address, c.phone AS company_phone,
      c.invoice_prefix AS company_invoice_prefix, c.order_prefix AS company_order_prefix,
      c.default_credit_days AS company_default_credit_days, c.status AS company_status
    FROM public.users u
    JOIN public.roles r ON r.id = u.role_id
    JOIN public.companies c ON c.id = u.company_id
    WHERE u.id = ${userId}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function loadUserByEmail(email: string): Promise<AuthUser | null> {
  const rows = await sql<AuthUser[]>`
    SELECT
      u.id, u.company_id, u.name, u.email, u.phone, u.address, u.business_name,
      u.status, u.password_hash, u.role_id, u.linked_distributor_id, u.linked_retailer_id,
      r.name AS role_name, r.permissions AS role_permissions,
      c.name AS company_name, c.code AS company_code, c.gst_no AS company_gst_no,
      c.address AS company_address, c.phone AS company_phone,
      c.invoice_prefix AS company_invoice_prefix, c.order_prefix AS company_order_prefix,
      c.default_credit_days AS company_default_credit_days, c.status AS company_status
    FROM public.users u
    JOIN public.roles r ON r.id = u.role_id
    JOIN public.companies c ON c.id = u.company_id
    WHERE lower(u.email) = ${email.trim().toLowerCase()}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export function serializeCompany(u: AuthUser) {
  return {
    id: u.company_id,
    name: u.company_name,
    company_name: u.company_name,
    code: u.company_code,
    gst_no: u.company_gst_no || "",
    address: u.company_address ?? "",
    phone: u.company_phone || "",
    invoice_prefix: u.company_invoice_prefix || "INV",
    order_prefix: u.company_order_prefix || "ORD",
    default_credit_days: Number(u.company_default_credit_days ?? 30),
    status: u.company_status,
  };
}

export function serializeUser(u: AuthUser) {
  const linkedEntityId = u.linked_retailer_id ?? u.linked_distributor_id ?? null;
  return {
    id: u.id,
    company_id: u.company_id,
    company: serializeCompany(u),
    name: u.name,
    email: u.email,
    phone: u.phone,
    address: u.address ?? "",
    business_name: u.business_name ?? null,
    status: u.status,
    role: {
      id: u.role_id,
      name: u.role_name,
      permissions: u.role_permissions || {},
    },
    linked_distributor_id: u.linked_distributor_id ?? null,
    linked_retailer_id: u.linked_retailer_id ?? null,
    linked_entity_id: linkedEntityId,
  };
}

export function hasPerm(user: AuthUser, perm: string | string[]): boolean {
  const map = user.role_permissions || {};
  if (Array.isArray(perm)) return perm.some((p) => map[p] === true);
  return map[perm] === true;
}

export function requirePerm(user: AuthUser, perm: string | string[]): void {
  if (!hasPerm(user, perm)) {
    throw new ApiError(403, "You do not have permission to perform this action.");
  }
}

export async function requireAuth(req: Request): Promise<AuthUser> {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) throw new ApiError(401, "Authentication credentials were not provided.");
  const token = auth.slice(7).trim();
  if (!token) throw new ApiError(401, "Authentication token is empty.");
  const payload = await verifyJwt(token, "access");
  const user = await loadUserById(payload.user_id);
  if (!user || user.status !== "active" || user.company_status !== "active") {
    throw new ApiError(401, "Account or company is inactive.");
  }
  const fp = await passwordFingerprint(user.password_hash);
  if (!timingSafeEqual(payload.pwd_fp || "", fp)) {
    throw new ApiError(401, "Session invalidated due to password change. Please sign in again.");
  }
  return user;
}

// deno-lint-ignore no-explicit-any
export async function pushAuditLog(dbClient: any, companyId: number, user: AuthUser | null, action: string, details: string) {
  await dbClient`
    INSERT INTO public.audit_logs (date, user_name, role_name, action, details, created_at, company_id, user_id)
    VALUES (${todayISO()}, ${user?.name ?? "System"}, ${user?.role_name ?? "System"}, ${action}, ${details}, NOW(), ${companyId}, ${user?.id ?? null})
  `;
}

// Simple per-isolate rate limiter (defense in depth on auth endpoints)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
export function checkRateLimit(bucket: string, limit: number, windowSec: number): void {
  const now = Date.now();
  const entry = rateBuckets.get(bucket);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(bucket, { count: 1, resetAt: now + windowSec * 1000 });
    return;
  }
  entry.count += 1;
  if (entry.count > limit) {
    throw new ApiError(429, "Too many requests. Please wait a moment and try again.");
  }
}
