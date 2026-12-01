import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "chatrepos_admin";
const SESSION_TTL_SECONDS = 8 * 60 * 60;

function getAdminPassword(env) {
  const password = env?.ADMIN_PASSWORD;
  return typeof password === "string" && password.length >= 16 ? password : null;
}

export function isAdminConfigured(env) {
  return getAdminPassword(env) !== null;
}

export function verifyAdminPassword(candidate, env) {
  const password = getAdminPassword(env);
  if (!password || typeof candidate !== "string") return false;

  const expected = createHmac("sha256", password).update("chatrepos-admin-password").digest();
  const actual = createHmac("sha256", candidate).update("chatrepos-admin-password").digest();
  return timingSafeEqual(expected, actual);
}

function getCookieValue(req) {
  const cookie = req.headers.get("cookie");
  if (!cookie) return null;

  const entry = cookie.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`));
  return entry ? entry.slice(COOKIE_NAME.length + 1) : null;
}

export function hasAdminSession(req, env) {
  const password = getAdminPassword(env);
  const token = getCookieValue(req);
  if (!password || !token) return false;

  const [expiresAt, nonce, signature] = token.split(".");
  if (!/^\d+$/.test(expiresAt || "") || !nonce || !signature) return false;
  if (Number(expiresAt) <= Math.floor(Date.now() / 1000)) return false;

  const payload = `${expiresAt}.${nonce}`;
  const expected = createHmac("sha256", password).update(payload).digest();
  let actual;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return false;
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createAdminCookie(req, env) {
  const password = getAdminPassword(env);
  if (!password) throw new Error("ADMIN_PASSWORD must be at least 16 characters.");

  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const nonce = randomBytes(18).toString("base64url");
  const payload = `${expiresAt}.${nonce}`;
  const signature = createHmac("sha256", password).update(payload).digest("base64url");
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";

  return `${COOKIE_NAME}=${payload}.${signature}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

export function clearAdminCookie(req) {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0${secure}`;
}
