/** Preparing uploaded files (photos and attachments). */

const MAX_DIMENSION = 2560;
/** Uploads travel as base64 inside a JSON request (server limit 64 MB incl. overhead) */
export const MAX_ATTACHMENT_BYTES = 40 * 1024 * 1024;

/** Whether an uploaded file is treated as a photo (otherwise it becomes an attachment). */
export function isPhotoFile(file: File): boolean {
  return file.type.startsWith("image/") && file.type !== "image/svg+xml";
}

/** Data URL of an attachment, with its original file name as `name` parameter. */
export async function attachmentToDataUrl(file: File): Promise<string> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(`The file is too large (max. ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB)`);
  }
  if (file.size === 0) throw new Error("The file is empty");
  const url = await readAsDataUrl(file);
  const comma = url.indexOf(",");
  let header = url.slice(5, comma).replace(/;base64$/, "");
  if (header === "" || header === "application/octet-stream") header = file.type || "application/octet-stream";
  return `data:${header};name=${encodeURIComponent(file.name)};base64,${url.slice(comma + 1)}`;
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

/**
 * Converts an image file into a data URL. Large images are scaled down (longest side
 * MAX_DIMENSION pixels) and re-encoded as JPEG, to keep uploads and storage reasonable.
 * Images the browser cannot decode (e.g., HEIC on some browsers) are kept as they are.
 */
export async function imageFileToDataUrl(file: File): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return readAsDataUrl(file);
  }
  try {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 3 * 1024 * 1024 && (file.type === "image/jpeg" || file.type === "image/png" || file.type === "image/webp")) {
      return await readAsDataUrl(file);
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.9);
  } finally {
    bitmap.close();
  }
}
