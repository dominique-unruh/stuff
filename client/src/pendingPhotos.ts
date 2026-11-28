/**
 * Photos handed from the search page to a new create page (the "New" button takes a photo with the
 * scanner camera that is already running). Keyed by the create page's unique number.
 */
const pending = new Map<number, string>();

export function setPendingPhoto(unique: number, dataUrl: string) {
  pending.set(unique, dataUrl);
}

export function getPendingPhoto(unique: number): string | undefined {
  return pending.get(unique);
}

export function clearPendingPhoto(unique: number) {
  pending.delete(unique);
}
