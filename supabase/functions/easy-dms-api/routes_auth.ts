import {
  buildRefreshCookieHeader,
  checkRateLimit,
  clearRefreshCookieHeader,
  hashPassword,
  issueTokenPair,
  loadUserByEmail,
  loadUserById,
  passwordFingerprint,
  pushAuditLog,
  readRefreshCookie,
  requireAuth,
  requirePerm,
  serializeCompany,
  serializeUser,
  signJwt,
  validatePasswordStrength,
  verifyJwt,
  verifyPassword,
} from "./auth.ts";
import { ApiError, jsonResponse, parseJsonBody, parsePosInt, sql, toNum } from "./db.ts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+\d][\d\s()-]*$/;
const PREFIX_RE = /^[A-Za-z0-9_-]+$/;

function cleanPhone(raw: unknown, required = true): string {
  const s = String(raw ?? "").trim();
  if (!s) {
    if (required) throw new ApiError(400, { phone: "Enter a valid contact number (7-15 digits)." });
    return "";
  }
  const digits = s.replace(/\D/g, "");
  if (!PHONE_RE.test(s) || digits.length < 7 || digits.length > 15) {
    throw new ApiError(400, { phone: "Enter a valid contact number (7-15 digits)." });
  }
  return s;
}

function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
}

export async function handleAuthRoute(req: Request, path: string): Promise<Response | null> {
  const method = req.method.toUpperCase();

  // POST /api/auth/register-company/
  if (path === "/auth/register-company" && method === "POST") {
    checkRateLimit(`reg:${clientIp(req)}`, 10, 3600);
    const body = await parseJsonBody(req);
    const companyName = String(body.company_name || body.business_name || "").trim();
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const phone = cleanPhone(body.phone, true);
    const password = String(body.password || "");
    const address = String(body.address || body.company_address || "").trim();
    const gstNo = String(body.gst_no || "").trim().toUpperCase();

    if (!companyName) throw new ApiError(400, { company_name: "Company name is required." });
    if (!name) throw new ApiError(400, { name: "Full name is required." });
    if (!EMAIL_RE.test(email)) throw new ApiError(400, { email: "Enter a valid email address." });
    const pwdErr = validatePasswordStrength(password);
    if (pwdErr) throw new ApiError(400, { password: pwdErr });

    const existing = await sql`SELECT id FROM public.users WHERE lower(email) = ${email} LIMIT 1`;
    if (existing.length > 0) {
      throw new ApiError(400, { email: "An account with this email already exists." });
    }

    const pwdHash = await hashPassword(password);

    const createdUserId = await sql.begin(async (tx) => {
      const roles = await tx`SELECT id FROM public.roles WHERE name = 'Super Admin' LIMIT 1`;
      if (!roles[0]) throw new ApiError(500, "System roles are not seeded.");

      const lastRow = await tx`SELECT COALESCE(MAX(id), 0) AS max_id FROM public.companies`;
      let num = Number(lastRow[0].max_id) + 1;
      let code = `CMP-${String(num).padStart(4, "0")}`;
      for (let i = 0; i < 10; i++) {
        const dup = await tx`SELECT id FROM public.companies WHERE code = ${code} LIMIT 1`;
        if (dup.length === 0) break;
        num += 1;
        code = `CMP-${String(num).padStart(4, "0")}`;
      }

      const [company] = await tx`
        INSERT INTO public.companies (name, code, gst_no, address, phone, invoice_prefix, order_prefix, default_credit_days, status)
        VALUES (${companyName}, ${code}, ${gstNo}, ${address || null}, ${phone}, 'INV', 'ORD', 30, 'active')
        RETURNING id
      `;
      const [user] = await tx`
        INSERT INTO public.users (company_id, role_id, name, email, password_hash, phone, address, business_name, status)
        VALUES (${company.id}, ${roles[0].id}, ${name}, ${email}, ${pwdHash}, ${phone}, ${address || null}, ${companyName}, 'active')
        RETURNING id
      `;
      await tx`
        INSERT INTO public.audit_logs (date, user_name, role_name, action, details, created_at, company_id, user_id)
        VALUES (${new Date().toISOString().slice(0, 10)}, ${name}, 'Super Admin', 'Company Registered', ${`${companyName} (${code}) created`}, NOW(), ${company.id}, ${user.id})
      `;
      return user.id as number;
    });

    const user = await loadUserById(createdUserId);
    if (!user) throw new ApiError(500, "Failed to load created user.");
    const tokens = await issueTokenPair(user);
    return jsonResponse(
      { access: tokens.access, refresh: tokens.refresh, user: serializeUser(user), company: serializeCompany(user) },
      201,
      { "Set-Cookie": buildRefreshCookieHeader(tokens.refresh) },
    );
  }

  // POST /api/auth/login/
  if (path === "/auth/login" && method === "POST") {
    checkRateLimit(`login:${clientIp(req)}`, 20, 60);
    const body = await parseJsonBody(req);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!email || !password) throw new ApiError(400, "Email and password are required.");

    const user = await loadUserByEmail(email);
    if (!user) throw new ApiError(401, "No active account found with the given credentials.");
    if (user.status !== "active" || user.company_status !== "active") {
      throw new ApiError(401, "Account or company is inactive.");
    }
    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) {
      await pushAuditLog(sql, user.company_id, user, "User Login Failed", `Failed sign-in attempt for ${user.email}`).catch(() => {});
      throw new ApiError(401, "Incorrect email or password.");
    }

    const tokens = await issueTokenPair(user);
    await pushAuditLog(sql, user.company_id, user, "User Login", `${user.email} (${user.role_name}) signed in`).catch(() => {});
    return jsonResponse(
      { access: tokens.access, refresh: tokens.refresh, user: serializeUser(user) },
      200,
      { "Set-Cookie": buildRefreshCookieHeader(tokens.refresh) },
    );
  }

  // POST /api/auth/refresh/
  if (path === "/auth/refresh" && method === "POST") {
    checkRateLimit(`refresh:${clientIp(req)}`, 60, 60);
    const body = await parseJsonBody(req);
    const refreshToken = String(body.refresh || readRefreshCookie(req) || "").trim();
    if (!refreshToken) return jsonResponse({ detail: "Refresh token missing." }, 401);

    try {
      const payload = await verifyJwt(refreshToken, "refresh");
      const user = await loadUserById(payload.user_id);
      if (!user || user.status !== "active" || user.company_status !== "active") {
        throw new ApiError(401, "Account or company is inactive.");
      }
      const fp = await passwordFingerprint(user.password_hash);
      if (payload.pwd_fp !== fp) throw new ApiError(401, "Token revoked.");
      const access = await signJwt(
        { user_id: user.id, company_id: user.company_id, token_type: "access", pwd_fp: fp },
        30 * 60,
      );
      return jsonResponse({ access }, 200);
    } catch (err) {
      const msg = err instanceof ApiError ? String(err.body.detail || "Invalid or expired refresh token.") : "Invalid or expired refresh token.";
      return jsonResponse({ detail: msg }, 401, { "Set-Cookie": clearRefreshCookieHeader() });
    }
  }

  // POST /api/auth/logout/
  if (path === "/auth/logout" && method === "POST") {
    try {
      const user = await requireAuth(req);
      await pushAuditLog(sql, user.company_id, user, "User Logout", `${user.email} (${user.role_name}) signed out`).catch(() => {});
    } catch {
      // Clear cookie even if access token already expired
    }
    return jsonResponse(
      { detail: "Logged out successfully." },
      200,
      { "Set-Cookie": clearRefreshCookieHeader() },
    );
  }

  // POST /api/auth/change-password/
  if (path === "/auth/change-password" && method === "POST") {
    const user = await requireAuth(req);
    const body = await parseJsonBody(req);
    const currentPassword = String(body.current_password || "");
    const newPassword = String(body.new_password || "");
    if (!(await verifyPassword(currentPassword, user.password_hash))) {
      throw new ApiError(400, { current_password: "Current password is incorrect." });
    }
    const pwdErr = validatePasswordStrength(newPassword);
    if (pwdErr) throw new ApiError(400, { new_password: pwdErr });
    if (newPassword === currentPassword) {
      throw new ApiError(400, { new_password: "New password must be different from your current password." });
    }
    const newHash = await hashPassword(newPassword);
    await sql.begin(async (tx) => {
      await tx`UPDATE public.users SET password_hash = ${newHash} WHERE id = ${user.id} AND company_id = ${user.company_id}`;
      await pushAuditLog(tx, user.company_id, user, "Password Changed", `${user.email} changed their password`);
    });
    return jsonResponse(
      { detail: "Password changed successfully." },
      200,
      { "Set-Cookie": clearRefreshCookieHeader() },
    );
  }

  // POST /api/auth/forgot-password/ (generic non-enumerating 200)
  if (path === "/auth/forgot-password" && method === "POST") {
    checkRateLimit(`forgot:${clientIp(req)}`, 8, 3600);
    const body = await parseJsonBody(req);
    const email = String(body.email || "").trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw new ApiError(400, { email: "Enter a valid email address." });
    return jsonResponse(
      { detail: "If an active account with that email exists, please contact your company Super Admin to reset your password (SMTP not configured on free tier)." },
      200,
    );
  }

  // POST /api/auth/reset-password-confirm/
  if (path === "/auth/reset-password-confirm" && method === "POST") {
    throw new ApiError(400, "Password reset tokens require SMTP email configuration. Ask your Super Admin to update your account password.");
  }

  // GET /api/auth/me/
  if (path === "/auth/me" && method === "GET") {
    const user = await requireAuth(req);
    return jsonResponse(serializeUser(user));
  }

  // GET / PATCH /api/auth/company/
  if (path === "/auth/company" && (method === "GET" || method === "PATCH")) {
    const user = await requireAuth(req);
    if (method === "GET") return jsonResponse(serializeCompany(user));
    requirePerm(user, "settings:manage");
    const body = await parseJsonBody(req);
    const name = body.name !== undefined || body.company_name !== undefined
      ? String(body.name ?? body.company_name ?? "").trim()
      : user.company_name;
    if (!name) throw new ApiError(400, { name: "Company name cannot be empty." });
    const gstNo = body.gst_no !== undefined ? String(body.gst_no || "").trim().toUpperCase() : user.company_gst_no;
    const address = body.address !== undefined ? String(body.address || "").trim() : (user.company_address ?? "");
    const phone = body.phone !== undefined ? cleanPhone(body.phone, false) : user.company_phone;
    const invoicePrefix = body.invoice_prefix !== undefined ? String(body.invoice_prefix || "").trim() : user.company_invoice_prefix;
    const orderPrefix = body.order_prefix !== undefined ? String(body.order_prefix || "").trim() : user.company_order_prefix;
    if (!PREFIX_RE.test(invoicePrefix)) throw new ApiError(400, { invoice_prefix: "Invalid invoice prefix." });
    if (!PREFIX_RE.test(orderPrefix)) throw new ApiError(400, { order_prefix: "Invalid order prefix." });
    const creditDays = body.default_credit_days !== undefined ? Math.max(0, Math.floor(toNum(body.default_credit_days, 30))) : user.company_default_credit_days;

    await sql.begin(async (tx) => {
      await tx`
        UPDATE public.companies
        SET name = ${name}, gst_no = ${gstNo}, address = ${address || null}, phone = ${phone},
            invoice_prefix = ${invoicePrefix}, order_prefix = ${orderPrefix}, default_credit_days = ${creditDays}
        WHERE id = ${user.company_id}
      `;
      await pushAuditLog(tx, user.company_id, user, "Company Settings Updated", `${user.company_code} updated company settings`);
    });
    const fresh = await loadUserById(user.id);
    return jsonResponse(serializeCompany(fresh!));
  }

  // GET /api/auth/roles/
  if (path === "/auth/roles" && method === "GET") {
    const user = await requireAuth(req);
    requirePerm(user, ["roles:view", "users:manage"]);
    const roles = await sql`SELECT id, name, permissions FROM public.roles ORDER BY id`;
    return jsonResponse(roles);
  }

  // GET / POST /api/auth/users/
  if (path === "/auth/users" && (method === "GET" || method === "POST")) {
    const user = await requireAuth(req);
    requirePerm(user, "users:manage");

    if (method === "GET") {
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
        WHERE u.company_id = ${user.company_id}
        ORDER BY u.id
      `;
      return jsonResponse(rows.map(serializeUser));
    }

    const body = await parseJsonBody(req);
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const phone = cleanPhone(body.phone, true);
    const password = String(body.password || "");
    const status = String(body.status || "active").trim().toLowerCase() === "inactive" ? "inactive" : "active";
    if (!name) throw new ApiError(400, { name: "Full name is required." });
    if (!EMAIL_RE.test(email)) throw new ApiError(400, { email: "Enter a valid email address." });
    const pwdErr = validatePasswordStrength(password);
    if (pwdErr) throw new ApiError(400, { password: pwdErr });

    const roleId = parsePosInt(body.role_id, "role_id");
    const [role] = await sql`SELECT id, name FROM public.roles WHERE id = ${roleId} LIMIT 1`;
    if (!role) throw new ApiError(400, { role_id: "Invalid role selected." });
    if (role.name === "Super Admin") {
      throw new ApiError(400, { role_id: "Cannot assign Super Admin role via user creation." });
    }

    let linkedDistId: number | null = body.linked_distributor_id ? parsePosInt(body.linked_distributor_id, "linked_distributor_id") : null;
    let linkedRetId: number | null = body.linked_retailer_id ? parsePosInt(body.linked_retailer_id, "linked_retailer_id") : null;

    if (role.name === "Distributor" || role.name === "Salesman") {
      linkedRetId = null;
      if (linkedDistId) {
        const [d] = await sql`SELECT id FROM public.distributors WHERE id = ${linkedDistId} AND company_id = ${user.company_id}`;
        if (!d) throw new ApiError(400, { linked_distributor_id: "Distributor does not belong to your company." });
      }
    } else if (role.name === "Retailer") {
      if (!linkedRetId) throw new ApiError(400, { linked_retailer_id: "Retailer users must be linked to a Retailer shop." });
      const [r] = await sql`
        SELECT r.id, r.distributor_id FROM public.retailers r
        JOIN public.distributors d ON d.id = r.distributor_id
        WHERE r.id = ${linkedRetId} AND d.company_id = ${user.company_id}
      `;
      if (!r) throw new ApiError(400, { linked_retailer_id: "Retailer does not belong to your company." });
      linkedDistId = null;
    } else {
      linkedDistId = null;
      linkedRetId = null;
    }

    const dup = await sql`SELECT id FROM public.users WHERE lower(email) = ${email} LIMIT 1`;
    if (dup.length > 0) throw new ApiError(400, { email: "An account with this email already exists." });

    const pwdHash = await hashPassword(password);
    const createdId = await sql.begin(async (tx) => {
      const [u] = await tx`
        INSERT INTO public.users (company_id, role_id, name, email, password_hash, phone, status, linked_distributor_id, linked_retailer_id)
        VALUES (${user.company_id}, ${role.id}, ${name}, ${email}, ${pwdHash}, ${phone}, ${status}, ${linkedDistId}, ${linkedRetId})
        RETURNING id
      `;
      await pushAuditLog(tx, user.company_id, user, "User Created", `${name} (${role.name}) [${email}]`);
      return u.id as number;
    });
    const fresh = await loadUserById(createdId);
    return jsonResponse(serializeUser(fresh!), 201);
  }

  // GET / PATCH /api/auth/users/:id/
  const userDetailMatch = path.match(/^\/auth\/users\/(\d+)$/);
  if (userDetailMatch && (method === "GET" || method === "PATCH")) {
    const user = await requireAuth(req);
    requirePerm(user, "users:manage");
    const targetId = Number(userDetailMatch[1]);
    const target = await loadUserById(targetId);
    if (!target || target.company_id !== user.company_id) throw new ApiError(404, "User not found.");
    if (method === "GET") return jsonResponse(serializeUser(target));

    const body = await parseJsonBody(req);
    const nextName = body.name !== undefined ? String(body.name || "").trim() : target.name;
    if (!nextName) throw new ApiError(400, { name: "Name cannot be empty." });
    const nextEmail = body.email !== undefined ? String(body.email || "").trim().toLowerCase() : target.email;
    if (!EMAIL_RE.test(nextEmail)) throw new ApiError(400, { email: "Enter a valid email address." });
    if (nextEmail !== target.email.toLowerCase()) {
      const dup = await sql`SELECT id FROM public.users WHERE lower(email) = ${nextEmail} AND id <> ${target.id}`;
      if (dup.length > 0) throw new ApiError(400, { email: "Email already exists." });
    }
    const nextPhone = body.phone !== undefined ? cleanPhone(body.phone, Boolean(target.phone)) : target.phone;
    let nextStatus = body.status !== undefined ? String(body.status).trim().toLowerCase() : target.status;
    if (nextStatus !== "active" && nextStatus !== "inactive") nextStatus = target.status;
    if (target.id === user.id && nextStatus === "inactive") {
      throw new ApiError(400, "You cannot deactivate your own account.");
    }

    let nextRoleId = target.role_id;
    let nextRoleName = target.role_name;
    if (body.role_id !== undefined) {
      const parsedRoleId = parsePosInt(body.role_id, "role_id");
      const [role] = await sql`SELECT id, name FROM public.roles WHERE id = ${parsedRoleId}`;
      if (!role) throw new ApiError(400, { role_id: "Invalid role." });
      if (target.role_name === "Super Admin" && role.name !== "Super Admin") {
        throw new ApiError(400, "Cannot change Super Admin's role.");
      }
      if (target.role_name !== "Super Admin" && role.name === "Super Admin") {
        throw new ApiError(400, "Cannot promote operational user to Super Admin.");
      }
      nextRoleId = role.id;
      nextRoleName = role.name;
    }

    let nextDist = body.linked_distributor_id !== undefined
      ? (body.linked_distributor_id === null || body.linked_distributor_id === "" ? null : parsePosInt(body.linked_distributor_id, "linked_distributor_id"))
      : target.linked_distributor_id;
    let nextRet = body.linked_retailer_id !== undefined
      ? (body.linked_retailer_id === null || body.linked_retailer_id === "" ? null : parsePosInt(body.linked_retailer_id, "linked_retailer_id"))
      : target.linked_retailer_id;

    if (nextRoleName === "Distributor" || nextRoleName === "Salesman") {
      nextRet = null;
      if (nextDist) {
        const [d] = await sql`SELECT id FROM public.distributors WHERE id = ${nextDist} AND company_id = ${user.company_id}`;
        if (!d) throw new ApiError(400, { linked_distributor_id: "Distributor does not belong to your company." });
      }
    } else if (nextRoleName === "Retailer") {
      nextDist = null;
      if (!nextRet) throw new ApiError(400, { linked_retailer_id: "Retailer users must be linked to a Retailer." });
      const [r] = await sql`
        SELECT r.id FROM public.retailers r JOIN public.distributors d ON d.id = r.distributor_id
        WHERE r.id = ${nextRet} AND d.company_id = ${user.company_id}
      `;
      if (!r) throw new ApiError(400, { linked_retailer_id: "Retailer does not belong to your company." });
    } else {
      nextDist = null;
      nextRet = null;
    }

    await sql.begin(async (tx) => {
      await tx`
        UPDATE public.users
        SET name = ${nextName}, email = ${nextEmail}, phone = ${nextPhone},
            status = ${nextStatus}, role_id = ${nextRoleId},
            linked_distributor_id = ${nextDist}, linked_retailer_id = ${nextRet}
        WHERE id = ${target.id} AND company_id = ${user.company_id}
      `;
      await pushAuditLog(tx, user.company_id, user, "User Updated", `${nextName} [${nextEmail}] updated`);
    });
    const fresh = await loadUserById(target.id);
    return jsonResponse(serializeUser(fresh!));
  }

  return null;
}
