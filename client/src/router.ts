/**
 * Hash-based routing with the same URLs as the old app:
 *   #search, #item/<id>, #create/<n>, #createcode/<code>
 * plus #pack/<id>. `#create/<n>` and `#createcode/...` accept `?location=<id>`.
 */
import { useSyncExternalStore } from "react";
import { parseCode, codeToString, type Code } from "../../shared/codes.ts";

export type Route =
  | { page: "search" }
  | { page: "item"; id: string }
  | { page: "create"; unique: number; code?: Code; location?: string }
  | { page: "pack"; id: string };

/** Old app's encoding for `#createcode/...` (like encodeURIComponent, but ' ' -> '+' and ':' kept). */
function encodeCodePath(s: string): string {
  return encodeURIComponent(s).replace(/%20/g, "+").replace(/%3A/gi, ":");
}
function decodeCodePath(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
}

export function parseRoute(hash: string): Route | null {
  const h = hash.replace(/^#/, "");
  const [path, query = ""] = splitOnce(h, "?");
  const params = new URLSearchParams(query);
  const location = params.get("location") ?? undefined;
  let m: RegExpExecArray | null;
  if (path === "" || path === "search") return { page: "search" };
  if ((m = /^item\/(-?\d+)$/.exec(path))) return { page: "item", id: m[1] };
  if ((m = /^pack\/(-?\d+)$/.exec(path))) return { page: "pack", id: m[1] };
  if ((m = /^create\/(\d+)$/.exec(path))) return { page: "create", unique: Number(m[1]), location };
  if (path === "create") return { page: "create", unique: newUnique(), location };
  if ((m = /^createcode\/(.*)$/s.exec(path))) {
    try {
      return { page: "create", unique: 0, code: parseCode(decodeCodePath(m[1])), location };
    } catch {
      return null;
    }
  }
  return null;
}

function splitOnce(s: string, sep: string): [string, string | undefined] {
  const i = s.indexOf(sep);
  return i < 0 ? [s, undefined] : [s.slice(0, i), s.slice(i + 1)];
}

export function routeToHash(route: Route): string {
  switch (route.page) {
    case "search":
      return "#search";
    case "item":
      return `#item/${route.id}`;
    case "pack":
      return `#pack/${route.id}`;
    case "create": {
      const q = route.location ? `?location=${route.location}` : "";
      if (route.code) return `#createcode/${encodeCodePath(codeToString(route.code))}${q}`;
      return `#create/${route.unique}${q}`;
    }
  }
}

export function newUnique(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

function subscribe(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

export function useHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash);
}

export function navigate(route: Route, replace = false) {
  const hash = routeToHash(route);
  if (replace) {
    const url = new URL(window.location.href);
    url.hash = hash;
    window.history.replaceState(window.history.state, "", url);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    window.location.hash = hash;
  }
}

/** Absolute URL of an item page (used for links between items in descriptions). */
export function itemPageUrl(id: string): string {
  const url = new URL(window.location.href);
  url.hash = `#item/${id}`;
  return url.toString();
}

/** If `url` points to an item page of this app, returns the item id. */
export function itemIdFromUrl(url: string): string | undefined {
  try {
    const u = new URL(url, window.location.href);
    const here = new URL(window.location.href);
    if (u.origin !== here.origin || u.pathname !== here.pathname) return undefined;
    const route = parseRoute(u.hash);
    return route?.page === "item" ? route.id : undefined;
  } catch {
    return undefined;
  }
}
