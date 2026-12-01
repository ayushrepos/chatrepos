import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const SESSION_COOKIE = "chatrepos_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getSessionSecret(env) {
  const secret = env?.SESSION_SECRET || env?.ADMIN_PASSWORD;
  return typeof secret === "string" && secret.length >= 16 ? secret : null;
}

function sign(value, secret) {
  return createHmac("sha256", secret)
    .update(`chatrepos-session:${value}`)
    .digest("base64url");
}

function safeEqual(first, second) {
  const a = Buffer.from(String(first));
  const b = Buffer.from(String(second));
  return a.length === b.length && timingSafeEqual(a, b);
}

function readCookie(req) {
  const header = req.headers.get("cookie");
  if (!header) return null;

  const entry = header
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));

  return entry ? decodeURIComponent(entry.slice(SESSION_COOKIE.length + 1)) : null;
}

function cookieAttributes(req, maxAge) {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;
}

export function readSession(req, env) {
  const secret = getSessionSecret(env);
  if (!secret) return null;

  const token = readCookie(req);
  if (!token) return null;

  const [sessionId, expiresAt, signature] = token.split(".");
  if (!SESSION_ID_PATTERN.test(sessionId || "")) return null;
  if (!/^\d+$/.test(expiresAt || "")) return null;
  if (Number(expiresAt) <= Math.floor(Date.now() / 1000)) return null;

  const expected = sign(`${sessionId}.${expiresAt}`, secret);
  if (!safeEqual(signature, expected)) return null;

  return { sessionId, expiresAt: Number(expiresAt) };
}

export function issueSession(req, env) {
  const existing = readSession(req, env);
  if (existing) return { ...existing, setCookie: null };

  const secret = getSessionSecret(env);
  if (!secret) throw new Error("SESSION_SECRET or ADMIN_PASSWORD must be configured.");

  const sessionId = randomUUID();
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const signature = sign(`${sessionId}.${expiresAt}`, secret);

  return {
    sessionId,
    expiresAt,
    setCookie: `${SESSION_COOKIE}=${sessionId}.${expiresAt}.${signature}; ${cookieAttributes(
      req,
      SESSION_TTL_SECONDS
    )}`,
  };
}

export function clearSessionCookie(req) {
  return `${SESSION_COOKIE}=; ${cookieAttributes(req, 0)}`;
}

export function sessionIdFrom(req, env) {
  return readSession(req, env)?.sessionId || null;
}
