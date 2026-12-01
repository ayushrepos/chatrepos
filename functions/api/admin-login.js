import { createAdminCookie, isAdminConfigured, verifyAdminPassword } from "../_shared/_admin.js";

export async function onRequest({ request: req, env }) {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  if (!isAdminConfigured(env)) {
    return Response.json({ error: "Admin login is not configured." }, { status: 503 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!verifyAdminPassword(body.password, env)) {
    return Response.json({ error: "Incorrect password." }, { status: 401 });
  }

  return Response.json(
    { status: "authenticated" },
    {
      headers: {
        "Set-Cookie": createAdminCookie(req, env),
        "Cache-Control": "no-store",
      },
    }
  );
};
