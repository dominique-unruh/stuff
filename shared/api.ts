/** JSON API between client and server. All paths are relative to `<context>/api/`. */
import type { Item, ItemId } from "./item.ts";

/** An item together with the version of its file on the server (hash of the file content). */
export interface VersionedItem {
  item: Item;
  version: string;
}

export interface PathEntry {
  id: ItemId;
  name: string;
  /** The referenced item does not exist */
  missing?: boolean;
  /** First photo of the referenced item */
  photo?: string;
}

export interface SearchResult extends VersionedItem {
  /** Location chain, innermost first (`path[0]` is the item's location). */
  path: PathEntry[];
  /** True if the item is (directly or indirectly) in the Trash */
  inTrash: boolean;
}

/** GET search?q=...&limit=...&showFirst=... */
export interface SearchResponse {
  results: SearchResult[];
  /** Total number of matches (results may be truncated to `limit`) */
  total: number;
}

/** GET items/:id */
export interface ItemResponse extends SearchResult {
  /** Number of items directly inside this item */
  contentsCount: number;
}

/** POST items */
export interface CreateItemRequest {
  /** `id` and `lastModified` are ignored. Photos may be `data:` URLs (they are stored as files). */
  item: Item;
}

/** PUT items/:id */
export interface UpdateItemRequest {
  /** Photos may be `data:` URLs (they are stored as files). `lastModified` is ignored. */
  item: Item;
  /** Version the edit is based on. If the file changed since, the server answers 409. `null` = overwrite. */
  baseVersion: string | null;
}

/** Body of a 409 response */
export interface ConflictResponse {
  error: string;
  current: VersionedItem | null;
}

/** POST items/:id/location */
export interface SetLocationRequest {
  location: ItemId | null;
}

/** POST trash/empty, POST items/:id/delete-permanently */
export interface DeleteResponse {
  deleted: number;
}

/** GET status */
export interface StatusResponse {
  username: string;
  trashId: ItemId;
  /** Item files that could not be read */
  brokenFiles: { file: string; error: string }[];
}

export interface ErrorResponse {
  error: string;
}
