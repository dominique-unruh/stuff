/** QR/barcodes, stored as `FORMAT:content` (same semantics as the old `Code` class). */

export interface Code {
  /** ZXing format name such as `QR_CODE` or `EAN_13`; `undefined` = unknown */
  format?: string;
  content: string;
}

const CODE_REGEX = /^([A-Za-z0-9_-]+):([\s\S]*)$/;

export function parseCode(s: string): Code {
  const m = CODE_REGEX.exec(s);
  if (!m) throw new Error(`Invalid QR/barcode specifier: ${s}`);
  return m[1] === "UNKNOWN" ? { content: m[2] } : { format: m[1], content: m[2] };
}

export function isValidCodeString(s: string): boolean {
  return CODE_REGEX.test(s);
}

export function codeToString(code: Code): string {
  return `${code.format ?? "UNKNOWN"}:${code.content}`;
}

/** Contents must be equal, and formats must be equal if both are known. */
export function codesMatch(a: Code, b: Code): boolean {
  return a.content === b.content && (a.format === undefined || b.format === undefined || a.format === b.format);
}

const URL_REGEX = /^https?:\/\/.*$/s;
const ISBN_REGEX = /^978[0-9]{10}$/;

/** A web link for a code (if any), same rules as the old app. */
export function codeLink(code: Code): string | undefined {
  const format = code.format ?? "UNKNOWN";
  const content = code.content;
  if (format === "QR_CODE" && URL_REGEX.test(content)) return content;
  if (format === "EAN_13" && ISBN_REGEX.test(content)) return `https://www.goodreads.com/search?query=${content}`;
  if (["EAN_13", "EAN_8", "UPC_A", "UPC_E"].includes(format)) return `https://www.barcodelookup.com/${encodeURIComponent(content)}`;
  return undefined;
}

/** Formats offered when typing in a code manually. */
export const MANUAL_CODE_FORMATS = ["UNKNOWN", "QR_CODE", "EAN_13", "EAN_8", "UPC_A", "UPC_E", "CODE_128", "CODE_39", "DATA_MATRIX"];

/** Human-friendly format label */
export function formatLabel(format: string | undefined): string {
  return format === undefined ? "Code" : format.replace(/_/g, "-");
}
