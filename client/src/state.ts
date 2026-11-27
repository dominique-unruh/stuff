/** Cross-cutting client state: page context and unsaved-changes tracking. */
import { createContext, useContext, useEffect, useSyncExternalStore } from "react";

export interface PageContextValue {
  /** Unique key of the page instance (pages are kept alive while hidden) */
  pageKey: string;
  visible: boolean;
}

export const PageContext = createContext<PageContextValue>({ pageKey: "default", visible: true });

export function usePage(): PageContextValue {
  return useContext(PageContext);
}

// ---------------------------------------------------------------- unsaved changes

const dirtyPages = new Set<string>();
const listeners = new Set<() => void>();
let dirtyVersion = 0;

function notify() {
  dirtyVersion++;
  for (const l of listeners) l();
}

export function setDirty(key: string, dirty: boolean) {
  const had = dirtyPages.has(key);
  if (dirty === had) return;
  if (dirty) dirtyPages.add(key);
  else dirtyPages.delete(key);
  notify();
}

export function isDirty(key: string): boolean {
  return dirtyPages.has(key);
}

export function anyDirty(): boolean {
  return dirtyPages.size > 0;
}

export function useDirtyPages(): ReadonlySet<string> {
  useSyncExternalStore(
    cb => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => dirtyVersion,
  );
  return dirtyPages;
}

/** Registers whether the editor identified by `key` has unsaved changes. */
export function useDirtyRegistration(key: string, dirty: boolean) {
  useEffect(() => {
    setDirty(key, dirty);
  }, [key, dirty]);
  useEffect(() => () => setDirty(key, false), [key]);
}

window.addEventListener("beforeunload", event => {
  if (anyDirty()) {
    event.preventDefault();
    // Legacy browsers
    event.returnValue = "";
  }
});
