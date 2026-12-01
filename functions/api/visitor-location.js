import {
  json,
  methodNotAllowed,
  rateLimit,
  tooManyRequests,
} from "../_shared/_security.js";

export async function onRequest({ request }) {
  if (request.method !== "GET") return methodNotAllowed("GET");

  const limited = rateLimit(request, "visitor-location", 30, 60_000);
  if (!limited.ok) return tooManyRequests(limited.retryAfter);

  const countryCode = request.cf?.country;
  const countryName =
    countryCode && countryCode !== "XX"
      ? new Intl.DisplayNames(["en"], { type: "region" }).of(countryCode)
      : null;

  return json({ countryName: countryName || null });
}
