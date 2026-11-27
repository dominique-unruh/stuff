/**
 * Stateless sessions in a signed cookie (HMAC-SHA256), similar to Play's session cookie.
 * The session contains the logged-in user and a CSRF token.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export interface Session {
  /** Logged in user (email address) */
  user?: string;
  /** User in the process of registering (after Google login, before consent) */
  registerUser?: string;
  /** CSRF token */
  csrf: string;
  /** Expiry, seconds since epoch */
  exp: number;
}

export const SESSION_COOKIE = "stuff_session";
/** Sessions last 7 days and are extended when used (like the old app's `session.maxAge=7d`). */
export const SESSION_MAX_AGE_S = 7 * 24 * 3600;
const RENEW_AFTER_S = 24 * 3600;

function sign(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function encodeSession(secret: string, session: Session): string {
  const payload = Buffer.from(JSON.stringify(session), "utf-8").toString("base64url");
  return `${payload}.${sign(secret, payload)}`;
}

export function decodeSession(secret: string, cookie: string | undefined): Session | null {
  if (!cookie) return null;
  const dot = cookie.indexOf(".");
  if (dot < 0) return null;
  const payload = cookie.slice(0, dot);
  const signature = Buffer.from(cookie.slice(dot + 1));
  const expected = Buffer.from(sign(secret, payload));
  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as Session;
    if (typeof session.csrf !== "string" || typeof session.exp !== "number") return null;
    if (session.exp < Date.now() / 1000) return null;
    return session;
  } catch {
    return null;
  }
}

export function newSession(fields: Partial<Session> = {}): Session {
  return { csrf: randomBytes(18).toString("base64url"), exp: 0, ...fields };
}

/** Whether a session cookie should be re-issued to extend its lifetime. */
export function needsRenewal(session: Session): boolean {
  return session.exp - Date.now() / 1000 < SESSION_MAX_AGE_S - RENEW_AFTER_S;
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
