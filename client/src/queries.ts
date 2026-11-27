/** Data fetching hooks (TanStack Query) and notifications. */
import { useQuery, useQueryClient, keepPreviousData, type QueryClient } from "@tanstack/react-query";
import { useSnackbar, type SnackbarKey } from "notistack";
import { createElement, useCallback, useEffect } from "react";
import { Button } from "@mui/material";
import { api, ApiError, loginUrl } from "./api.ts";
import type { ItemId } from "../../shared/item.ts";
import type { VersionedItem } from "../../shared/api.ts";
import { usePage } from "./state.ts";

function retry(failureCount: number, error: Error): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 2;
}

/** Loads an item. Always revalidated when the page becomes visible (data may have changed elsewhere). */
export function useItem(id: ItemId) {
  const { visible } = usePage();
  const query = useQuery({ queryKey: ["item", id], queryFn: () => api.getItem(id), retry, staleTime: 0 });
  const { refetch } = query;
  useEffect(() => {
    if (visible) void refetch();
  }, [visible, refetch]);
  return query;
}

export function useSearch(q: string, limit: number, showFirst?: ItemId, enabled = true) {
  const { visible } = usePage();
  const query = useQuery({
    queryKey: ["search", q, limit, showFirst ?? null],
    queryFn: () => api.search(q, limit, showFirst),
    placeholderData: keepPreviousData,
    retry,
    enabled,
    staleTime: 0,
  });
  const { refetch } = query;
  useEffect(() => {
    if (visible && enabled) void refetch();
  }, [visible, enabled, refetch]);
  return query;
}

/** Call after any modification: updates the cached item and refetches everything that may be affected. */
export function afterWrite(queryClient: QueryClient, written?: VersionedItem) {
  if (written) {
    queryClient.setQueryData(["item", written.item.id], (old: unknown) =>
      old ? { ...(old as object), item: written.item, version: written.version } : old);
  }
  void queryClient.invalidateQueries();
}

export function useAfterWrite() {
  const queryClient = useQueryClient();
  return useCallback((written?: VersionedItem) => afterWrite(queryClient, written), [queryClient]);
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export function useNotify() {
  const { enqueueSnackbar, closeSnackbar } = useSnackbar();
  const success = useCallback((message: string, action?: { label: string; onClick: () => void }) => {
    enqueueSnackbar(message, {
      variant: "success",
      action: action
        ? (key: SnackbarKey) => createElement(Button, {
          color: "inherit", size: "small",
          onClick: () => {
            closeSnackbar(key);
            action.onClick();
          },
        }, action.label)
        : undefined,
    });
  }, [enqueueSnackbar, closeSnackbar]);
  const error = useCallback((message: string, err?: unknown) => {
    if (err !== undefined) console.error(message, err);
    const auth = err instanceof ApiError && err.isAuthError;
    const detail = err !== undefined ? `: ${errorMessage(err)}` : "";
    enqueueSnackbar(`${message}${detail}`, {
      variant: "error",
      persist: auth,
      autoHideDuration: 10000,
      action: (key: SnackbarKey) => createElement("span", null,
        auth ? createElement("a", { href: loginUrl(), target: "_blank", rel: "noopener", style: { color: "inherit", marginRight: 8 } }, "Log in (new tab)") : null,
        createElement(Button, { color: "inherit", size: "small", onClick: () => closeSnackbar(key) }, "Dismiss")),
    });
  }, [enqueueSnackbar, closeSnackbar]);
  const info = useCallback((message: string) => {
    enqueueSnackbar(message, { variant: "info" });
  }, [enqueueSnackbar]);
  return { success, error, info };
}
