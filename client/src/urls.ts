/** Conversion between extended URLs (`localstuff:`) and browser URLs. */
import { parseExtendedUrl, localItemUrl } from "../../shared/extendedUrl.ts";
import { config } from "./config.ts";
import { itemIdFromUrl, itemPageUrl } from "./router.ts";
import DOMPurify from "dompurify";

/** Browser URL for a photo (`localstuff:<id>/<file>`, `data:`, or external URL). */
export function photoUrl(url: string): string {
  const parsed = parseExtendedUrl(url);
  if (parsed.kind === "file") {
    return `${config.urlPathPrefix}/files/${encodeURIComponent(config.username)}/${parsed.id}/${parsed.file}`;
  }
  if (parsed.kind === "item") return itemPageUrl(parsed.id);
  return url;
}

function parseHtml(html: string): HTMLTemplateElement {
  const template = document.createElement("template");
  template.innerHTML = html;
  return template;
}

/**
 * Applies `f` to all link targets in an HTML fragment. Returns the original string unchanged
 * if no link changed (to avoid needless reformatting of stored HTML).
 * Like the old app, link texts that are equal to the URL are updated, too.
 */
export function mapLinks(html: string, f: (href: string) => string): string {
  if (!html.includes("<a")) return html;
  const template = parseHtml(html);
  let changed = false;
  for (const a of template.content.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href")!;
    const newHref = f(href);
    if (newHref !== href) {
      changed = true;
      a.setAttribute("href", newHref);
      if (a.textContent === href) a.textContent = newHref;
    }
  }
  return changed ? template.innerHTML : html;
}

/** For editing: `localstuff:<id>` links become links to item pages. */
export function resolveItemLinks(html: string): string {
  return mapLinks(html, href => {
    const parsed = parseExtendedUrl(href);
    return parsed.kind === "item" ? itemPageUrl(parsed.id) : href;
  });
}

/** For saving: links to item pages of this app become `localstuff:<id>`. */
export function externalizeItemLinks(html: string): string {
  return mapLinks(html, href => {
    const id = itemIdFromUrl(href);
    return id !== undefined ? localItemUrl(id) : href;
  });
}

let hookInstalled = false;

/** Sanitized HTML for displaying a description (item links resolved to in-app links). */
export function descriptionToSafeHtml(html: string): string {
  if (!hookInstalled) {
    hookInstalled = true;
    DOMPurify.addHook("afterSanitizeAttributes", node => {
      if (node.tagName === "A") {
        const href = node.getAttribute("href") ?? "";
        if (!href.startsWith("#")) {
          node.setAttribute("target", "_blank");
          node.setAttribute("rel", "noopener noreferrer");
        }
      }
    });
  }
  const resolved = mapLinks(html, href => {
    const parsed = parseExtendedUrl(href);
    return parsed.kind === "item" ? `#item/${parsed.id}` : href;
  });
  return DOMPurify.sanitize(resolved, { USE_PROFILES: { html: true } });
}

/** Elements that start a new line (their text must not be glued to the neighboring text). */
const LINE_ELEMENTS = "br, p, div, li, ul, ol, h1, h2, h3, h4, h5, h6, blockquote, pre, tr, td, th, hr, table";

/** Plain text of an HTML fragment (for previews); line breaks become spaces. */
export function htmlToText(html: string): string {
  if (html === "") return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const e of doc.body.querySelectorAll(LINE_ELEMENTS)) {
    e.before(" ");
    e.after(" ");
  }
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
}
