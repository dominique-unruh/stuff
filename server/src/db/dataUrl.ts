/** Parsing of `data:` URLs (photos uploaded by the client). */

export interface DataUrl {
  mediaType: string;
  data: Buffer;
}

export function parseDataUrl(url: string): DataUrl {
  const m = /^data:([^,]*?),(.*)$/s.exec(url);
  if (!m) throw new Error("Invalid data URL");
  const params = m[1].split(";");
  const base64 = params.length > 1 && params[params.length - 1].toLowerCase() === "base64";
  if (base64) params.pop();
  const mediaType = (params[0] || "text/plain").trim().toLowerCase();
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
  return { mediaType, data };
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

/** Content type for serving a stored file, by extension. */
export function contentTypeForFile(filename: string): string {
  const ext = filename.slice(filename.lastIndexOf(".")).toLowerCase();
  for (const [type, e] of Object.entries(EXTENSIONS)) if (e === ext) return type;
  if (ext === ".jpeg") return "image/jpeg";
  return "application/octet-stream";
}
