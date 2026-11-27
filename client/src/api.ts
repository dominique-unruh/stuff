/** Client for the server's JSON API. */
import type {
  ConflictResponse, ItemResponse, SearchResponse, StatusResponse, VersionedItem, DeleteResponse,
} from "../../shared/api.ts";
import type { Item, ItemId } from "../../shared/item.ts";
import { config } from "./config.ts";

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
  get isConflict(): boolean {
    return this.status === 409;
  }
  get conflict(): ConflictResponse | undefined {
    return this.status === 409 ? this.body as ConflictResponse : undefined;
  }
  get isAuthError(): boolean {
    return this.status === 401;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${config.urlPathPrefix}/api/${path}`, {
      method,
      headers: method === "GET" ? {} : { "Content-Type": "application/json", "Csrf-Token": config.csrfToken },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    throw new ApiError(0, "Could not reach the server (network problem?).");
  }
  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  if (!response.ok) {
    const message = (json as { error?: string } | undefined)?.error ?? `Server error (${response.status} ${response.statusText})`;
    throw new ApiError(response.status, message, json);
  }
  if (json === undefined) throw new ApiError(response.status, "Invalid response from the server.");
  return json as T;
}

function checkVersioned(v: VersionedItem): VersionedItem {
  if (typeof v?.version !== "string" || typeof v?.item?.id !== "string") {
    throw new ApiError(500, "Invalid response from the server.");
  }
  return v;
}

export const api = {
  search: (q: string, limit: number, showFirst?: ItemId) =>
    request<SearchResponse>("GET", `search?q=${encodeURIComponent(q)}&limit=${limit}${showFirst ? `&showFirst=${showFirst}` : ""}`),
  getItem: (id: ItemId) => request<ItemResponse>("GET", `items/${id}`),
  createItem: async (item: Item) => checkVersioned(await request<VersionedItem>("POST", "items", { item })),
  updateItem: async (item: Item, baseVersion: string | null) =>
    checkVersioned(await request<VersionedItem>("PUT", `items/${item.id}`, { item, baseVersion })),
  setLocation: async (id: ItemId, location: ItemId | null) =>
    checkVersioned(await request<VersionedItem>("POST", `items/${id}/location`, { location })),
  touch: (id: ItemId) => request<object>("POST", `items/${id}/touch`),
  trash: async (id: ItemId) => checkVersioned(await request<VersionedItem>("POST", `items/${id}/trash`)),
  restore: async (id: ItemId) => checkVersioned(await request<VersionedItem>("POST", `items/${id}/restore`)),
  deletePermanently: (id: ItemId) => request<DeleteResponse>("POST", `items/${id}/delete-permanently`),
  emptyTrash: () => request<DeleteResponse>("POST", "trash/empty"),
  status: () => request<StatusResponse>("GET", "status"),
};

export const backupUrl = () => `${config.urlPathPrefix}/api/backup.zip`;
export const qrSheetUrl = () => `${config.urlPathPrefix}/qrsheet`;
export const logoutUrl = () => `${config.urlPathPrefix}/logout`;
export const loginUrl = () => `${config.urlPathPrefix}/login`;
