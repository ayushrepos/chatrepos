import {
  createAdminCookie,
  isAdminConfigured,
  verifyAdminPassword,
} from "../_shared/_admin.js";
import {
  json,
  methodNotAllowed,
  rateLimit,
  rejectCrossOrigin,
  requireBodySize,
  requireJson,
  tooManyRequests,
} from "../_shared/_security.js";

export async function onRequest({ request: req, env }) {
  if (req.method !== "POST") return methodNotAllowed("POST");

  const originError = rejectCrossOrigin(req);
  if (originError) return originError;
  const contentTypeError = requireJson(req);
  if (contentTypeError) return contentTypeError;
  const bodySizeError = requireBodySize(req);
  if (bodySizeError) return bodySizeError;

  const limited = rateLimit(req, "admin-login", 5, 15 * 60_000);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  if (!isAdminConfigured(env)) {
    return json({ error: "Admin login is not configured." }, { status: 503 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!verifyAdminPassword(body.password, env)) {
    return json({ error: "Incorrect password." }, { status: 401 });
  }

  return json(
    { status: "authenticated" },
    { headers: { "Set-Cookie": createAdminCookie(req, env) } }
  );
}
