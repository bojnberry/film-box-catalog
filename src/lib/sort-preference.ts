import { useSyncExternalStore } from "react";
import { isSortField, type SortDirection, type SortField } from "./library-options";

const key = "movie-box-library-sort";
const changed = "movie-box-library-sort-changed";
const defaultSort = "title:asc";
let fallback = defaultSort;

function getSort() {
  try {
    return localStorage.getItem(key) ?? defaultSort;
  } catch {
    return fallback;
  }
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(changed, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(changed, listener);
  };
}

export function useSortPreference() {
  const saved = useSyncExternalStore(subscribe, getSort, () => defaultSort);
  const [field, order] = saved.split(":");
  return {
    sort: isSortField(field) ? field : "title" as const,
    direction: order === "desc" ? "desc" as const : "asc" as const,
  };
}

export function saveSortPreference(sort: SortField, direction: SortDirection) {
  const value = `${sort}:${direction}`;
  fallback = value;
  try {
    localStorage.setItem(key, value);
  } catch {
    // The in-memory preference still applies when storage is unavailable.
  }
  window.dispatchEvent(new Event(changed));
}
