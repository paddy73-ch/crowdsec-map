import { useEffect, useRef, useState } from "react";
import { Bookmark, X } from "lucide-react";
import { SAVED_SEARCHES_STORAGE_KEY } from "../lib/constants.js";
import { addSavedSearch, describeSearch, isEmptySearch, parseSavedSearches, removeSavedSearch, serializeSavedSearches } from "../lib/savedSearches.js";

function readState() {
  try {
    return parseSavedSearches(window.localStorage.getItem(SAVED_SEARCHES_STORAGE_KEY));
  } catch {
    return { saved: [], recent: [] };
  }
}

export function useSavedSearches() {
  const [state, setState] = useState(readState);
  const update = (change) => setState((current) => {
    const next = change(current);
    if (next !== current) {
      try {
        const raw = serializeSavedSearches(next);
        if (raw) window.localStorage.setItem(SAVED_SEARCHES_STORAGE_KEY, raw);
        else window.localStorage.removeItem(SAVED_SEARCHES_STORAGE_KEY);
      } catch { /* storage unavailable: the searches just won't survive a reload */ }
    }
    return next;
  });
  return [state, update];
}

// Bookmark button of the Decisions view: save the current search under a name, reuse saved and recent ones.
export function SavedSearchesMenu({ state, update, current, onApply }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => { if (!rootRef.current?.contains(event.target)) setOpen(false); };
    const onKey = (event) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const apply = (search) => { onApply(search); setOpen(false); };
  const save = (event) => {
    event.preventDefault();
    if (!name.trim() || isEmptySearch(current)) return;
    update((value) => addSavedSearch(value, name, current));
    setName("");
  };

  return (
    <div className="savedSearches" ref={rootRef}>
      <button type="button" className="savedSearchesToggle" aria-expanded={open} aria-haspopup="true" title="Saved searches" onClick={() => setOpen((value) => !value)}>
        <Bookmark size={16} /> Saved{state.saved.length ? ` (${state.saved.length})` : ""}
      </button>
      {open && (
        <div className="savedSearchesMenu" role="dialog" aria-label="Saved searches">
          <form className="savedSearchesSave" onSubmit={save}>
            <input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder={isEmptySearch(current) ? "Search first, then save it" : "Name for the current search"} aria-label="Name for the current search" disabled={isEmptySearch(current)} />
            <button type="submit" disabled={!name.trim() || isEmptySearch(current)}>Save</button>
          </form>
          <strong className="savedSearchesHeading">Saved</strong>
          {state.saved.length === 0 && <p className="savedSearchesEmpty">No saved searches yet.</p>}
          <ul>
            {state.saved.map((entry) => (
              <li key={entry.name}>
                <button type="button" className="savedSearchesItem" onClick={() => apply(entry)} title={describeSearch(entry)}>
                  <span>{entry.name}</span><small>{describeSearch(entry)}</small>
                </button>
                <button type="button" className="savedSearchesRemove" aria-label={`Delete saved search ${entry.name}`} title="Delete" onClick={() => update((value) => removeSavedSearch(value, entry.name))}><X size={14} /></button>
              </li>
            ))}
          </ul>
          {state.recent.length > 0 && (
            <>
              <strong className="savedSearchesHeading">Recent</strong>
              <ul>
                {state.recent.map((entry) => (
                  <li key={`${entry.query}|${entry.origin}`}>
                    <button type="button" className="savedSearchesItem" onClick={() => apply(entry)} title={describeSearch(entry)}><small>{describeSearch(entry)}</small></button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
