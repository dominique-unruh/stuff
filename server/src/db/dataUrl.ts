/** Parsing of `data:` URLs (photos uploaded by the client). */

export interface DataUrl {
  mediaType: string;
  data: Buffer;
  /** Original file name (`name=` parameter, used by the client for attachments) */
  name?: string;
}

export function parseDataUrl(url: string): DataUrl {
  const m = /^data:([^,]*?),(.*)$/s.exec(url);
  if (!m) throw new Error("Invalid data URL");
  const params = m[1].split(";");
  const base64 = params.length > 1 && params[params.length - 1].toLowerCase() === "base64";
  if (base64) params.pop();
  const mediaType = (params[0] || "application/octet-stream").trim().toLowerCase();
  let name: string | undefined;
  for (const param of params.slice(1)) {
    const eq = param.indexOf("=");
    if (eq > 0 && param.slice(0, eq).trim().toLowerCase() === "name") {
      try {
        name = decodeURIComponent(param.slice(eq + 1));
      } catch {
        name = param.slice(eq + 1);
      }
    }
  }
  let data: Buffer;
  if (base64) {
    const b64 = m[2].replace(/\s+/g, "");
    // Buffer.from silently skips invalid characters; we do not want to store a corrupted photo
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) throw new Error("Invalid base64 data");
    data = Buffer.from(b64, "base64");
  } else {
    data = Buffer.from(decodeURIComponent(m[2]), "utf-8");
  }
  if (data.length === 0) throw new Error("Empty data URL");
  return { mediaType, data, name };
}

/** File extension for a media type (incl. dot), same choices as Apache Tika (used by the old server). */
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/pjpeg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/avif": ".avif",
  "image/heic": ".heic",
  "image/heif": ".heif",
  "image/bmp": ".bmp",
  "image/tiff": ".tiff",
  "image/svg+xml": ".svg",
  "application/pdf": ".pdf",
  "text/plain": ".txt",
};

export function extensionForMediaType(mediaType: string): string {
  return EXTENSIONS[mediaType] ?? ".data";
}

const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp",
  ".avif": "image/avif", ".heic": "image/heic", ".heif": "image/heif", ".bmp": "image/bmp", ".tif": "image/tiff",
  ".tiff": "image/tiff", ".svg": "image/svg+xml", ".pdf": "application/pdf", ".txt": "text/plain; charset=utf-8",
  ".zip": "application/zip", ".mp4": "video/mp4", ".mp3": "audio/mpeg",
};

/** Content types that are safe to display inline in the browser (cannot run scripts in our origin). */
const INLINE_SAFE = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/heic", "image/heif",
  "image/bmp", "image/tiff", "application/pdf", "text/plain; charset=utf-8", "video/mp4", "audio/mpeg"]);

/** Content type for serving a stored file, by extension, and whether it may be shown inline. */
export function contentTypeForFile(filename: string): { type: string; inline: boolean } {
  const dot = filename.lastIndexOf(".");
  const type = (dot >= 0 ? CONTENT_TYPES[filename.slice(dot).toLowerCase()] : undefined) ?? "application/octet-stream";
  return { type, inline: INLINE_SAFE.has(type) };
}

/**
 * Turns an uploaded file's name into a name allowed in the DB (`[A-Za-z0-9_@,][A-Za-z0-9_@,.-]*`),
 * keeping it recognizable (e.g. "Bedienungsanleitung Bohrer (2019).pdf" -> "Bedienungsanleitung_Bohrer_2019_.pdf").
 * Returns undefined if nothing usable remains.
 */
export function sanitizeFileName(name: string): string | undefined {
  let result = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^A-Za-z0-9_@,.-]+/g, "_")
    .replace(/^[.-]+/, "");
  if (result.length > 100) {
    const dot = result.lastIndexOf(".");
    const ext = dot > 0 && result.length - dot <= 10 ? result.slice(dot) : "";
    result = result.slice(0, 100 - ext.length) + ext;
  }
  return result === "" || result === "_" ? undefined : result;
}
