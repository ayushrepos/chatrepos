import { clearAdminCookie } from "../_shared/_admin.js";

export async function onRequest({ request: req }) {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  return Response.json(
    { status: "signed_out" },
    { headers: { "Set-Cookie": clearAdminCookie(req) } }
  );
};
