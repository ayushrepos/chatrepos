import { getDb } from "../_shared/_db.js";
import { hasAdminSession } from "../_shared/_admin.js";
import { cleanupInactiveData } from "../_shared/_presence.js";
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

  const limited = rateLimit(req, "admin-cleanup", 12, 60_000);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  if (!hasAdminSession(req, env)) {
    return json({ error: "Admin authentication required." }, { status: 401 });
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

  const action = typeof body.action === "string" ? body.action : "";
  if (action !== "inactive") {
    return json({ error: "Unsupported cleanup action." }, { status: 400 });
  }

  const db = getDb(env);
  const result = await cleanupInactiveData(db, Date.now());

  return json({ status: "cleaned", ...result });
}
