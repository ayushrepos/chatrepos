import { clearSessionCookie, issueSession } from "../_shared/_session.js";
import {
  json,
  methodNotAllowed,
  rateLimit,
  rejectCrossOrigin,
  tooManyRequests,
} from "../_shared/_security.js";

export async function onRequest({ request: req, env }) {
  const limited = rateLimit(req, "session", 60, 60_000);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  if (req.method === "DELETE") {
    const originError = rejectCrossOrigin(req);
    if (originError) return originError;
    return json(
      { status: "signed_out" },
      { headers: { "Set-Cookie": clearSessionCookie(req) } }
    );
  }

  if (req.method !== "GET") {
    return methodNotAllowed("GET, DELETE");
  }

  try {
    const session = issueSession(req, env);
    const headers = session.setCookie ? { "Set-Cookie": session.setCookie } : {};
    return json({ sessionId: session.sessionId }, { headers });
  } catch {
    return json(
      {
        error:
          "Session service is not configured. Set SESSION_SECRET (recommended) or ADMIN_PASSWORD.",
      },
      { status: 503 }
    );
  }
}
