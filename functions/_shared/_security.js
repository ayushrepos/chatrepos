const SECURITY_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy":
    "accelerometer=(), camera=(self), geolocation=(), gyroscope=(), magnetometer=(), microphone=(self), payment=(), usb=(), interest-cohort=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Content-Security-Policy":
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "X-Permitted-Cross-Domain-Policies": "none",
  "X-Robots-Tag": "noindex, nofollow",
};

const buckets = new Map();

export function securityHeaders(extra = {}) {
  return { ...SECURITY_HEADERS, ...extra };
}

export function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: securityHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...(init.headers || {}),
    }),
  });
}

export function text(message, status = 200, extraHeaders = {}) {
  return new Response(message, {
    status,
    headers: securityHeaders({
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    }),
  });
}

export function empty(status = 204) {
  return new Response(null, { status, headers: securityHeaders() });
}

export function methodNotAllowed(allow = "GET") {
  return text("Method Not Allowed", 405, { Allow: allow });
}

export function clientIp(req) {
  const forwarded = req.headers.get("x-forwarded-for");
  return (
    req.headers.get("cf-connecting-ip") ||
    (forwarded ? forwarded.split(",")[0].trim() : "") ||
    "unknown"
  );
}

export function rateLimit(req, scope, limit, windowMs, identity = null) {
  const key = `${scope}:${identity || clientIp(req)}`;
  const now = Date.now();
  let bucket = buckets.get(key);

  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }

  bucket.count += 1;

  if (buckets.size > 20000) {
    for (const [bucketKey, value] of buckets) {
      if (now >= value.resetAt) buckets.delete(bucketKey);
    }
    if (buckets.size > 20000) {
      const excess = buckets.size - 15000;
      let removed = 0;
      for (const bucketKey of buckets.keys()) {
        buckets.delete(bucketKey);
        removed += 1;
        if (removed >= excess) break;
      }
    }
  }

  if (bucket.count > limit) {
    return {
      ok: false,
      retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  return { ok: true };
}

export function tooManyRequests(retryAfter) {
  return json(
    { error: "Too many requests. Please wait a moment and try again." },
    { status: 429, headers: { "Retry-After": String(Math.max(1, retryAfter)) } }
  );
}

export function sameOrigin(req) {
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const originUrl = new URL(origin);
      const requestUrl = new URL(req.url);
      if (originUrl.protocol !== requestUrl.protocol || originUrl.host !== requestUrl.host) {
        return false;
      }
    } catch {
      return false;
    }
  }

  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && !["same-origin", "same-site", "none"].includes(fetchSite)) {
    return false;
  }

  return true;
}

export function rejectCrossOrigin(req) {
  return sameOrigin(req) ? null : text("Forbidden", 403);
}

export function requireJson(req) {
  const contentType = (req.headers.get("content-type") || "").toLowerCase();
  return contentType.includes("application/json") ? null : text("Unsupported Media Type", 415);
}

export function requireBodySize(req, maxBytes = 16_384) {
  const header = req.headers.get("content-length");
  if (header && /^\d+$/.test(header) && Number(header) > maxBytes) {
    return text("Payload Too Large", 413);
  }
  return null;
}
