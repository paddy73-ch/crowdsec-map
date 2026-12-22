import { t } from "../i18n/index.js";
// Saved and recent searches of the Decisions view. A search is the search text plus the origin tile filter.
export const MAX_SAVED_SEARCHES = 30;
export const MAX_RECENT_SEARCHES = 5;

const text = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");

function cleanSearch(item) {
  return { query: text(item?.query, 500), origin: text(item?.origin, 60) };
}

export function isEmptySearch(search) {
  return !search.query && !search.origin;
}

export function sameSearch(a, b) {
  return a.query === b.query && a.origin === b.origin;
}

export function parseSavedSearches(raw) {
  try {
    const stored = JSON.parse(raw || "null");
    const saved = [];
    for (const item of Array.isArray(stored?.saved) ? stored.saved : []) {
      const name = text(item?.name, 60);
      const search = cleanSearch(item);
      if (name && !isEmptySearch(search) && !saved.some((entry) => entry.name === name)) saved.push({ name, ...search });
    }
    const recent = [];
    for (const item of Array.isArray(stored?.recent) ? stored.recent : []) {
      const search = cleanSearch(item);
      if (!isEmptySearch(search) && !recent.some((entry) => sameSearch(entry, search))) recent.push(search);
    }
    return { saved: saved.slice(0, MAX_SAVED_SEARCHES), recent: recent.slice(0, MAX_RECENT_SEARCHES) };
  } catch {
    return { saved: [], recent: [] };
  }
}

// A saved search with the same name is replaced; the newest comes first.
export function addSavedSearch(state, name, search) {
  const cleanName = text(name, 60);
  const clean = cleanSearch(search);
  if (!cleanName || isEmptySearch(clean)) return state;
  const saved = [{ name: cleanName, ...clean }, ...state.saved.filter((entry) => entry.name !== cleanName)].slice(0, MAX_SAVED_SEARCHES);
  return { ...state, saved };
}

export function removeSavedSearch(state, name) {
  return { ...state, saved: state.saved.filter((entry) => entry.name !== name) };
}

export function addRecentSearch(state, search) {
  const clean = cleanSearch(search);
  if (isEmptySearch(clean)) return state;
  if (state.recent[0] && sameSearch(state.recent[0], clean)) return state;
  const recent = [clean, ...state.recent.filter((entry) => !sameSearch(entry, clean))].slice(0, MAX_RECENT_SEARCHES);
  return { ...state, recent };
}

export function describeSearch(search) {
  return [search.query, search.origin ? t("origin: {origin}", { origin: search.origin }) : ""].filter(Boolean).join(" · ");
}

// An empty state is stored as nothing at all.
export function serializeSavedSearches(state) {
  return state.saved.length || state.recent.length ? JSON.stringify(state) : null;
}
