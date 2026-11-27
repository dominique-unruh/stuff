/**
 * Search query syntax (same as the old app, plus small improvements):
 *  - whitespace separated terms, all must match
 *  - `code:<urlencoded FORMAT:content>`: item has a matching QR/barcode
 *  - `location:<id>`: item is directly inside item <id>
 *  - otherwise: a word that must occur (case-insensitive, at a word start) in the name,
 *    the description text, or a code. The last word matches as a prefix
 *    unless the query ends with whitespace.
 */
import type { Item, ItemId } from "../../shared/item.ts";
import { parseCode, codesMatch, type Code } from "../../shared/codes.ts";

export type SearchTerm =
  | { kind: "word"; regex: RegExp }
  | { kind: "code"; code: Code }
  | { kind: "location"; id: ItemId };

export interface ParsedQuery {
  terms: SearchTerm[];
  /** True if the query explicitly asks for the contents of an item (then trashed items are not hidden) */
  explicitLocation: boolean;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Decodes like Java's URLDecoder (used by the old server): '+' is a space. */
function urlDecode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
}

function parseTerm(term: string, finished: boolean): SearchTerm {
  if (term.startsWith("code:")) {
    try {
      return { kind: "code", code: parseCode(urlDecode(term.slice(5))) };
    } catch {
      // fall through to a word search
    }
  }
  if (term.startsWith("location:")) {
    const id = term.slice(9);
    if (/^-?[0-9]+$/.test(id)) return { kind: "location", id: id.replace(/^(-?)0+(?=\d)/, "$1") };
  }
  const W = "[\\p{L}\\p{N}_]";
  return { kind: "word", regex: new RegExp(`(?<!${W})${escapeRegex(term)}${finished ? `(?!${W})` : ""}`, "iu") };
}

export function parseQuery(query: string): ParsedQuery {
  const terms = query.split(/\s+/).filter(t => t !== "");
  const finalBlank = query.length > 0 && /\s$/.test(query);
  const parsed = terms.map((t, i) => parseTerm(t, i < terms.length - 1 || finalBlank));
  return { terms: parsed, explicitLocation: parsed.some(t => t.kind === "location") };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };

/** Text content of an HTML fragment (approximate, for searching). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        try {
          return String.fromCodePoint(cp);
        } catch {
          return m;
        }
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
}

export function matches(item: Item, query: ParsedQuery, descriptionText: string): boolean {
  return query.terms.every(term => {
    switch (term.kind) {
      case "word":
        return term.regex.test(item.name) || term.regex.test(descriptionText)
          || item.codes.some(c => term.regex.test(c.slice(c.indexOf(":") + 1)));
      case "code":
        return item.codes.some(c => {
          try {
            return codesMatch(parseCode(c), term.code);
          } catch {
            return false;
          }
        });
      case "location":
        return item.location === term.id;
    }
  });
}
