/** The HTTP server (Fastify). All routes live under `config.context`. */
import Fastify, { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import fastifyCookie from "@fastify/cookie";
import fastifyFormbody from "@fastify/formbody";
import fastifyStatic from "@fastify/static";
import { OAuth2Client } from "google-auth-library";
import QRCode from "qrcode";
import yazl from "yazl";
import { createHmac, randomBytes, randomInt } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Config } from "./config.ts";
import { type Session, SESSION_COOKIE, SESSION_MAX_AGE_S, decodeSession, encodeSession, newSession, needsRenewal, safeEqual } from "./session.ts";
import { UserDbRegistry, HttpError } from "./db/userDb.ts";
import { contentTypeForFile } from "./db/dataUrl.ts";
import { loginPage, registerPage, messagePage, qrSheetPage, QR_MAX_COUNT, QR_MAX_SIZE, type QrSheetOptions } from "./views.ts";
import { isValidId, TRASH_ID } from "../../shared/item.ts";
import { FILE_NAME_REGEX } from "../../shared/extendedUrl.ts";
import type { CreateItemRequest, SetLocationRequest, StatusResponse, UpdateItemRequest } from "../../shared/api.ts";

declare module "fastify" {
  interface FastifyRequest {
    session: Session | null;
    sessionDirty: boolean;
  }
}

export interface AppOptions {
  /** Directory with the built client (output of `vite build`) */
  clientDir: string;
  /** Override for Google ID token verification (tests) */
  verifyGoogleToken?: (token: string) => Promise<{ email: string; emailVerified: boolean }>;
}

/** Characters for random QR sheet codes (no easily confused characters like 0/O, 1/l/I) */
const QR_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

export async function buildApp(config: Config, options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: process.env.STUFF_LOG_LEVEL ?? "info" },
    bodyLimit: config.maxBodyBytes,
    trustProxy: true,
    logController: new LogController({ disableRequestLogging: process.env.STUFF_LOG_REQUESTS !== "1" }),
  });
  const ctx = config.context;
  const p = (path: string) => ctx + path;
  const dbs = new UserDbRegistry(config.dbRoot);
  const googleClient = new OAuth2Client();
  const verifyGoogleToken = options.verifyGoogleToken ?? (async (token: string) => {
    const ticket = await googleClient.verifyIdToken({ idToken: token, audience: config.googleClientId });
    const payload = ticket.getPayload();
    if (!payload?.email) throw new Error("No email in token");
    return { email: payload.email, emailVerified: payload.email_verified !== false };
  });

  await app.register(fastifyCookie);
  await app.register(fastifyFormbody);

  // ---------------------------------------------------------------- hosts, headers, session

  app.addHook("onRequest", async (request, reply) => {
    if (config.allowedHosts.length > 0) {
      const host = (request.headers.host ?? "").toLowerCase();
      const hostname = host.replace(/:\d+$/, "");
      if (!config.allowedHosts.includes(host) && !config.allowedHosts.includes(hostname)) {
        return reply.code(400).type("text/plain").send("Host not allowed");
      }
    }
    request.session = decodeSession(config.secret, request.cookies[SESSION_COOKIE]);
    request.sessionDirty = request.session !== null && needsRenewal(request.session);
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "same-origin");
    reply.header("X-Frame-Options", "DENY");
  });

  app.addHook("onSend", async (request, reply, payload) => {
    if (request.sessionDirty && request.session) {
      request.session.exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_S;
      reply.setCookie(SESSION_COOKIE, encodeSession(config.secret, request.session), {
        path: ctx + "/",
        httpOnly: true,
        sameSite: "lax",
        secure: request.protocol === "https",
        maxAge: SESSION_MAX_AGE_S,
      });
    }
    return payload;
  });

  function setSession(request: FastifyRequest, session: Session) {
    request.session = session;
    request.sessionDirty = true;
  }

  function clearSession(reply: FastifyReply) {
    reply.clearCookie(SESSION_COOKIE, { path: ctx + "/" });
  }

  /** Session with a CSRF token (creating an anonymous one if needed). */
  function ensureSession(request: FastifyRequest): Session {
    if (!request.session) setSession(request, newSession());
    return request.session!;
  }

  function checkFormCsrf(request: FastifyRequest): boolean {
    const token = (request.body as Record<string, string> | undefined)?.csrf;
    return !!request.session && typeof token === "string" && safeEqual(token, request.session.csrf);
  }

  const html = (reply: FastifyReply, content: string, status = 200) =>
    reply.code(status).type("text/html; charset=utf-8").header("Cache-Control", "no-cache").send(content);

  // ---------------------------------------------------------------- static files

  await app.register(fastifyStatic, {
    root: join(options.clientDir, "assets"),
    prefix: p("/assets/"),
    decorateReply: false,
    immutable: true,
    maxAge: "365d",
    index: false,
  });
  for (const file of ["favicon.png", "no-photo.jpg"]) {
    app.get(p(`/${file}`), async (_request, reply) => {
      const data = await readFile(join(options.clientDir, file));
      return reply.type(contentTypeForFile(file).type).header("Cache-Control", "public, max-age=86400").send(data);
    });
  }

  // ---------------------------------------------------------------- app page

  let indexHtml: string | null = null;
  async function getIndexHtml(): Promise<string> {
    if (indexHtml === null || !config.production) indexHtml = await readFile(join(options.clientDir, "index.html"), "utf-8");
    return indexHtml;
  }

  if (ctx !== "") app.get(ctx, async (_request, reply) => reply.redirect(ctx + "/"));

  app.get(p("/"), async (request, reply) => {
    const session = request.session;
    if (!session?.user) return reply.redirect(p("/login"));
    if (!(await dbs.get(session.user).exists())) {
      clearSession(reply);
      return reply.redirect(p("/login"));
    }
    const nonce = randomBytes(16).toString("base64");
    const appConfig = { csrfToken: session.csrf, username: session.user, urlPathPrefix: ctx, trashId: TRASH_ID };
    const script = `<script nonce="${nonce}">window.STUFF_CONFIG = ${JSON.stringify(appConfig).replace(/</g, "\\u003c")};</script>`;
    const content = (await getIndexHtml()).replace("<!--STUFF_CONFIG-->", script);
    reply.header("Content-Security-Policy",
      `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src * data: blob:; `
      + `media-src 'self' blob:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; `
      + `form-action 'self'; frame-ancestors 'none'`);
    return html(reply, content);
  });

  // ---------------------------------------------------------------- authentication

  app.get(p("/login"), async (request, reply) => {
    const session = ensureSession(request);
    const nonce = randomBytes(16).toString("base64");
    reply.header("Content-Security-Policy",
      `default-src 'self'; script-src 'self' 'nonce-${nonce}' https://accounts.google.com/gsi/client; `
      + `frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/; `
      + `style-src 'self' 'nonce-${nonce}' https://accounts.google.com/gsi/style; img-src 'self' data: https:; `
      + `object-src 'none'; base-uri 'self'; frame-ancestors 'none'`);
    return html(reply, loginPage({ context: ctx, googleClientId: config.googleClientId, csrf: session.csrf, nonce, devLogin: config.devLogin }));
  });

  /**
   * CSRF token of a logged-in user. Derived from the user (not random per session) so that
   * logging in again in another tab (e.g., after the session expired) does not invalidate the
   * token of an already open app page that may contain unsaved changes.
   */
  const csrfFor = (user: string) => createHmac("sha256", config.secret).update(`csrf:${user}`).digest("base64url");

  async function loggedIn(request: FastifyRequest, reply: FastifyReply, user: string) {
    if (await dbs.get(user).exists()) {
      setSession(request, newSession({ user, csrf: csrfFor(user) }));
      return reply.redirect(p("/"));
    }
    setSession(request, newSession({ registerUser: user }));
    return reply.redirect(p("/register"));
  }

  const csrfFailurePage = (reply: FastifyReply) => html(reply, messagePage({
    context: ctx,
    title: "Invalid CSRF token",
    message: "This is probably caused by use of the back button in the browser at the wrong moment, or an expired session. It is nothing to worry about.",
    link: [p("/"), "Back to the app"],
  }), 403);

  app.post(p("/login"), async (request, reply) => {
    if (!checkFormCsrf(request)) return csrfFailurePage(reply);
    const credential = (request.body as Record<string, string>).credential;
    let identity;
    try {
      identity = await verifyGoogleToken(credential);
    } catch (e) {
      request.log.warn({ err: e }, "Google login failed");
      return html(reply, messagePage({ context: ctx, title: "Login failed", message: "Invalid ID token (authentication failed).", link: [p("/login"), "Try again"] }), 401);
    }
    if (!identity.emailVerified) {
      return html(reply, messagePage({ context: ctx, title: "Login failed", message: "Your email address is not verified by Google.", link: [p("/login"), "Back"] }), 401);
    }
    return loggedIn(request, reply, identity.email);
  });

  if (config.devLogin) {
    app.post(p("/login/dev"), async (request, reply) => {
      if (!checkFormCsrf(request)) return csrfFailurePage(reply);
      const email = String((request.body as Record<string, string>).email ?? "").trim();
      if (email === "") return reply.code(400).send("Email missing");
      return loggedIn(request, reply, email);
    });
  }

  app.get(p("/register"), async (request, reply) => {
    const user = request.session?.registerUser;
    if (!user) return html(reply, messagePage({ context: ctx, title: "Not allowed", message: "This page must only be reached through the login page!", link: [p("/login"), "Log in"] }), 401);
    return html(reply, registerPage({ context: ctx, user, csrf: request.session!.csrf }));
  });

  app.post(p("/register"), async (request, reply) => {
    if (!checkFormCsrf(request)) return csrfFailurePage(reply);
    const user = request.session?.registerUser;
    if (!user) return html(reply, messagePage({ context: ctx, title: "Not allowed", message: "This page must only be reached through the login page!", link: [p("/login"), "Log in"] }), 401);
    if ((request.body as Record<string, string>).agree !== "yes") {
      return html(reply, messagePage({ context: ctx, title: "Not registered", message: "You need to select \"I agree\".", link: [p("/register"), "Back"] }), 400);
    }
    await dbs.get(user).create();
    setSession(request, newSession({ user, csrf: csrfFor(user) }));
    return reply.redirect(p("/"));
  });

  app.get(p("/logout"), async (request, reply) => {
    request.sessionDirty = false;
    clearSession(reply);
    return html(reply, messagePage({ context: ctx, title: "Logged out", message: "You have been logged out.", link: [p("/login"), "Log in"] }));
  });

  // ---------------------------------------------------------------- authenticated non-API routes

  /** For page routes: redirects to login if not logged in. */
  function pageUser(request: FastifyRequest, reply: FastifyReply): string | null {
    const user = request.session?.user;
    if (!user) {
      reply.redirect(p("/login"));
      return null;
    }
    return user;
  }

  app.get<{ Params: { user: string; id: string; file: string } }>(p("/files/:user/:id/:file"), async (request, reply) => {
    const user = request.session?.user;
    if (!user) return reply.code(401).send("Not logged in");
    const { id, file } = request.params;
    if (request.params.user !== user) return reply.code(403).send("Forbidden");
    if (!isValidId(id) || !FILE_NAME_REGEX.test(file)) return reply.code(404).send("Not found");
    const path = dbs.get(user).paths.file(id, file);
    try {
      const s = await stat(path);
      if (!s.isFile()) return reply.code(404).send("Not found");
    } catch {
      return reply.code(404).send("Not found");
    }
    const { type, inline } = contentTypeForFile(file);
    // Files that could run scripts in our origin (HTML, SVG, ...) are only offered for download
    return reply.type(type)
      .header("Cache-Control", "private, max-age=604800, immutable")
      .header("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${file}"`)
      .send(createReadStream(path));
  });

  app.get<{ Querystring: Record<string, string> }>(p("/qrsheet"), async (request, reply) => {
    if (!pageUser(request, reply)) return reply;
    const q = request.query;
    const options: QrSheetOptions = {
      template: q.template,
      count: q.count ? Number(q.count) : undefined,
      size: q.size ? Number(q.size) : undefined,
    };
    const count = options.count ?? 200;
    const size = options.size ?? 150;
    let error: string | undefined;
    let codes: string[] = [];
    if (options.template !== undefined) {
      if (!options.template.includes("XXX")) error = "Template must contain XXX";
      else if (!Number.isInteger(count) || count < 1 || count > QR_MAX_COUNT) error = `Count must be between 1 and ${QR_MAX_COUNT}`;
      else if (!Number.isInteger(size) || size < 20 || size > QR_MAX_SIZE) error = `Size must be between 20 and ${QR_MAX_SIZE}`;
      else {
        codes = Array.from({ length: count }, () => {
          let random = "";
          for (let i = 0; i < 6; i++) random += QR_ALPHABET[randomInt(QR_ALPHABET.length)];
          return options.template!.replaceAll("XXX", random);
        });
      }
    }
    return html(reply, qrSheetPage({ context: ctx, options, codes, error }));
  });

  app.get<{ Querystring: { content?: string; size?: string } }>(p("/qrcode"), async (request, reply) => {
    if (!request.session?.user) return reply.code(401).send("Not logged in");
    const content = request.query.content ?? "";
    const size = Number(request.query.size ?? 150);
    if (!Number.isInteger(size) || size < 20 || size > QR_MAX_SIZE) return reply.code(400).send("Invalid size");
    const png = await QRCode.toBuffer(content, { type: "png", width: size, margin: 4, errorCorrectionLevel: "L" });
    return reply.type("image/png").header("Cache-Control", "private, max-age=604800, immutable").send(png);
  });

  // ---------------------------------------------------------------- JSON API

  /** Returns the logged-in user for API requests (and checks the CSRF token for modifying requests). */
  function apiUser(request: FastifyRequest): string {
    const session = request.session;
    if (!session?.user) throw new HttpError(401, "You are not logged in (anymore). Please log in again.");
    if (request.method !== "GET" && request.method !== "HEAD") {
      const token = request.headers["csrf-token"];
      if (typeof token !== "string" || !safeEqual(token, session.csrf)) {
        throw new HttpError(403, "Invalid CSRF token. Please reload the page.");
      }
    }
    return session.user;
  }

  function idParam(id: string): string {
    if (!isValidId(id)) throw new HttpError(400, `Invalid id ${id}`);
    return id;
  }

  app.register(async api => {
    api.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
      if (error instanceof HttpError) {
        if (error.status >= 500) request.log.error({ err: error }, error.message);
        return reply.code(error.status).header("Cache-Control", "no-store").send(error.body);
      }
      const status = error.statusCode;
      if (status && status >= 400 && status < 500) {
        return reply.code(status).send({ error: status === 413 ? "The data is too large (too many or too large photos?)" : error.message });
      }
      request.log.error({ err: error }, "API error");
      return reply.code(500).send({ error: `Server error: ${error.message}` });
    });
    api.addHook("onSend", async (_request, reply, payload) => {
      if (!reply.hasHeader("Cache-Control")) reply.header("Cache-Control", "no-store");
      return payload;
    });

    api.get<{ Querystring: { q?: string; limit?: string; showFirst?: string } }>("/search", async request => {
      const user = apiUser(request);
      const limit = Math.min(Math.max(Number(request.query.limit ?? 100) || 100, 1), 10000);
      const showFirst = request.query.showFirst && isValidId(request.query.showFirst) ? request.query.showFirst : undefined;
      return dbs.get(user).search(request.query.q ?? "", limit, showFirst);
    });

    api.get<{ Params: { id: string } }>("/items/:id", async request => {
      const user = apiUser(request);
      return dbs.get(user).getItem(idParam(request.params.id));
    });

    api.post<{ Body: CreateItemRequest }>("/items", async request => {
      const user = apiUser(request);
      return dbs.get(user).createItem(request.body?.item);
    });

    api.put<{ Params: { id: string }; Body: UpdateItemRequest }>("/items/:id", async request => {
      const user = apiUser(request);
      const baseVersion = request.body?.baseVersion;
      if (baseVersion !== null && typeof baseVersion !== "string") throw new HttpError(400, "baseVersion missing");
      return dbs.get(user).updateItem(idParam(request.params.id), request.body.item, baseVersion);
    });

    api.post<{ Params: { id: string }; Body: SetLocationRequest }>("/items/:id/location", async request => {
      const user = apiUser(request);
      const location = request.body?.location;
      if (location !== null && !isValidId(location)) throw new HttpError(400, "Invalid location");
      return dbs.get(user).setLocation(idParam(request.params.id), location ?? undefined);
    });

    api.post<{ Params: { id: string } }>("/items/:id/touch", async request => {
      const user = apiUser(request);
      dbs.get(user).touch(idParam(request.params.id));
      return {};
    });

    api.post<{ Params: { id: string } }>("/items/:id/trash", async request => {
      const user = apiUser(request);
      return dbs.get(user).moveToTrash(idParam(request.params.id));
    });

    api.post<{ Params: { id: string } }>("/items/:id/restore", async request => {
      const user = apiUser(request);
      return dbs.get(user).restore(idParam(request.params.id));
    });

    api.post<{ Params: { id: string } }>("/items/:id/delete-permanently", async request => {
      const user = apiUser(request);
      return { deleted: await dbs.get(user).deletePermanently(idParam(request.params.id)) };
    });

    api.post("/trash/empty", async request => {
      const user = apiUser(request);
      return { deleted: await dbs.get(user).deletePermanently() };
    });

    api.get("/status", async (request): Promise<StatusResponse> => {
      const user = apiUser(request);
      return { username: user, trashId: TRASH_ID, brokenFiles: await dbs.get(user).brokenFiles() };
    });

    api.get("/backup.zip", async (request, reply) => {
      const user = apiUser(request);
      const files = await dbs.get(user).backupFiles();
      const zip = new yazl.ZipFile();
      for (const [rel, abs] of files) zip.addFile(abs, `stuff-backup/${rel}`);
      zip.end();
      const date = new Date().toISOString().slice(0, 10);
      return reply.type("application/zip")
        .header("Content-Disposition", `attachment; filename="stuff-backup-${date}.zip"`)
        .send(zip.outputStream);
    });
  }, { prefix: p("/api") });

  return app;
}
