/** Server configuration, read from environment variables. */
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";

export interface Config {
  port: number;
  host: string;
  /** Directory containing one DB directory per user */
  dbRoot: string;
  googleClientId: string;
  /** URL path prefix under which the app is served, without trailing slash (e.g. "/people/unruh/stuff"), or "" */
  context: string;
  /** Secret for signing session cookies */
  secret: string;
  /** If non-empty, only requests with these Host headers are accepted */
  allowedHosts: string[];
  /** Development only: allows logging in as any user without Google. */
  devLogin: boolean;
  /** Maximum size of an API request body (contains photos as data URLs) */
  maxBodyBytes: number;
  production: boolean;
}

export function normalizeContext(context: string): string {
  let c = context.trim();
  while (c.endsWith("/")) c = c.slice(0, -1);
  if (c !== "" && !c.startsWith("/")) c = "/" + c;
  return c;
}

function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`Invalid STUFF_HTTP_PORT: ${JSON.stringify(value)}`);
  return port;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === "production";
  let secret = env.APPLICATION_SECRET ?? "";
  if (secret === "" || secret === "changeme") {
    if (production) throw new Error("APPLICATION_SECRET must be set (at least 32 characters)");
    secret = randomBytes(32).toString("hex");
    console.warn("APPLICATION_SECRET not set, using a random secret (sessions will not survive restarts)");
  }
  if (secret.length < 32) throw new Error("APPLICATION_SECRET must have at least 32 characters");
  const devLogin = env.STUFF_DEV_LOGIN === "1";
  if (devLogin && production) throw new Error("STUFF_DEV_LOGIN must not be used with NODE_ENV=production");
  if (devLogin) console.warn("WARNING: STUFF_DEV_LOGIN=1, anybody can log in as any user!");
  return {
    // Not STUFF_PORT: Kubernetes sets STUFF_PORT=tcp://... for a Service named "stuff"
    port: parsePort(env.STUFF_HTTP_PORT ?? "9000"),
    host: env.STUFF_HOST ?? "0.0.0.0",
    dbRoot: resolve(env.STUFF_DB_ROOT ?? "data/stuff-db"),
    googleClientId: env.STUFF_GOOGLE_CLIENT_ID ?? "796395836430-7k31sqvsd99ih8f6q7q3fd4rjmplch6h.apps.googleusercontent.com",
    context: normalizeContext(env.STUFF_CONTEXT ?? ""),
    secret,
    allowedHosts: (env.STUFF_ALLOWED_HOSTS ?? "").split(",").map(s => s.trim().toLowerCase()).filter(s => s !== ""),
    devLogin,
    maxBodyBytes: Number(env.STUFF_MAX_BODY_MB ?? 64) * 1024 * 1024,
    production,
  };
}
