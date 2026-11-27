/**
 * Item model shared by server and client. Mirrors the YAML format in `doc/db_format.md`.
 *
 * Ids are kept as decimal strings (not numbers) so that any 64-bit id that may exist in a DB
 * survives without loss of precision.
 */

export type ItemId = string;

export interface Item {
  id: ItemId;
  /** Plain text */
  name: string;
  /** HTML. Empty string if absent. */
  description: string;
  /** Extended URLs (see `extendedUrl.ts`); the first one is the main photo. */
  photos: string[];
  /** QR/barcodes as `FORMAT:content` strings (`UNKNOWN:content` if the format is unknown). */
  codes: string[];
  /** Attached files (e.g., manuals): local URLs `localstuff:<id>/<file>`. */
  files: string[];
  /** Seconds since epoch */
  lastModified: number;
  location?: ItemId;
  previousLocation?: ItemId;
}

/** Ids as they may appear in a DB (the old server used Java longs). */
export const ID_REGEX = /^(0|-?[1-9][0-9]*)$/;
/** Ids that can appear in `localstuff:` URLs and that the app creates. */
export const POSITIVE_ID_REGEX = /^[1-9][0-9]*$/;

/**
 * Id of the special "Trash" item. Deleting an item moves it into this item.
 * The Trash is an ordinary item as far as the storage format is concerned
 * (so the old app would simply show it as an item named "Trash").
 * Newly created items never get this id.
 */
export const TRASH_ID: ItemId = "1";

export function isValidId(id: unknown): id is ItemId {
  return typeof id === "string" && ID_REGEX.test(id) && id.length <= 20;
}

/** Location change with the same semantics as the old `Item.setLocation`:
 * the previous location is remembered (if there was one). */
export function withLocation(item: Item, location: ItemId | undefined): Item {
  const result: Item = { ...item, location, previousLocation: item.location ?? item.previousLocation };
  if (result.location === undefined) delete result.location;
  if (result.previousLocation === undefined) delete result.previousLocation;
  return result;
}

export function emptyItem(): Item {
  return { id: "", name: "", description: "", photos: [], codes: [], files: [], lastModified: 0 };
}

/** Structural equality of the persistent fields. */
export function itemsEqual(a: Item, b: Item): boolean {
  return a.id === b.id && a.name === b.name && a.description === b.description
    && a.lastModified === b.lastModified && a.location === b.location
    && a.previousLocation === b.previousLocation
    && arraysEqual(a.photos, b.photos) && arraysEqual(a.codes, b.codes) && arraysEqual(a.files, b.files);
}

/** Equality of the user-editable content (ignores id and lastModified). */
export function contentEqual(a: Item, b: Item): boolean {
  return a.name === b.name && a.description === b.description && a.location === b.location
    && arraysEqual(a.photos, b.photos) && arraysEqual(a.codes, b.codes) && arraysEqual(a.files, b.files);
}

function arraysEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
