import { clearAdminCookie } from "../_shared/_admin.js";
import {
  json,
  methodNotAllowed,
  rateLimit,
  rejectCrossOrigin,
  tooManyRequests,
} from "../_shared/_security.js";

export async function onRequest({ request: req }) {
  if (req.method !== "POST") return methodNotAllowed("POST");

  const originError = rejectCrossOrigin(req);
  if (originError) return originError;

  const limited = rateLimit(req, "admin-logout", 10, 60_000);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  return json(
    { status: "signed_out" },
    { headers: { "Set-Cookie": clearAdminCookie(req) } }
  );
}
