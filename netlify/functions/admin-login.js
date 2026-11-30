import { createAdminCookie, isAdminConfigured, verifyAdminPassword } from "./_admin.js";

export default async (req) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  if (!isAdminConfigured()) {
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

  if (!verifyAdminPassword(body.password)) {
    return Response.json({ error: "Incorrect password." }, { status: 401 });
  }

  return Response.json(
    { status: "authenticated" },
    {
      headers: {
        "Set-Cookie": createAdminCookie(req),
        "Cache-Control": "no-store",
      },
    }
  );
};
