import { createClient } from "@libsql/client/web";

const clients = new WeakMap();

export function getDb(env) {
  if (!env || typeof env !== "object") {
    throw new Error("Cloudflare environment bindings are required.");
  }

  let client = clients.get(env);
  if (!client) {
    if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) {
      throw new Error("TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must be configured.");
    }

    client = createClient({
      url: env.TURSO_DATABASE_URL,
      authToken: env.TURSO_AUTH_TOKEN,
    });
    clients.set(env, client);
  }

  return client;
}