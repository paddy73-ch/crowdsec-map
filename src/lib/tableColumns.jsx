import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Columns3, RotateCcw } from "lucide-react";
import { COLUMN_STORAGE_PREFIX, isDefaultColumnPrefs, moveColumn, parseColumnPrefs, toggleColumn, visibleColumnKeys } from "./columnPrefs.js";
import { t } from "../i18n/index.js";

// Column order and visibility of one table, saved in localStorage (and therefore part of the backup).
export function useTableColumns(name, columns) {
  const storageKey = `${COLUMN_STORAGE_PREFIX}${name}`;
  const keys = useMemo(() => columns.map((column) => column.key), [columns]);
  const [prefs, setPrefs] = useState(() => {
    try {
      return parseColumnPrefs(window.localStorage.getItem(storageKey), keys);
    } catch {
      return parseColumnPrefs(null, keys);
    }
  });

  useEffect(() => {
    try {
      if (isDefaultColumnPrefs(prefs, keys)) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors; the layout still works for this session.
    }
  }, [prefs, keys, storageKey]);

  const byKey = useMemo(() => new Map(columns.map((column) => [column.key, column])), [columns]);
  const visible = useMemo(() => visibleColumnKeys(prefs).map((key) => byKey.get(key)).filter(Boolean), [prefs, byKey]);
  const move = useCallback((from, to) => setPrefs((current) => ({ ...current, order: moveColumn(current.order, from, to) })), []);
  const toggle = useCallback((key) => setPrefs((current) => toggleColumn(current, key)), []);
  const reset = useCallback(() => setPrefs(parseColumnPrefs(null, keys)), [keys]);

  return { prefs, visible, byKey, move, toggle, reset, isDefault: isDefaultColumnPrefs(prefs, keys) };
}

// Header cell that can be dragged onto another header to change the column order (desktop only).
export function useColumnDrag(move) {
  const [dragKey, setDragKey] = useState(null);
  const [overKey, setOverKey] = useState(null);
  const headerProps = (key) => ({
    draggable: true,
    onDragStart: (event) => {
      setDragKey(key);
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", key);
    },
    onDragOver: (event) => {
      if (!dragKey) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (overKey !== key) setOverKey(key);
    },
    onDragLeave: () => setOverKey((current) => (current === key ? null : current)),
    onDrop: (event) => {
      event.preventDefault();
      if (dragKey && dragKey !== key) move(dragKey, key);
      setDragKey(null);
      setOverKey(null);
    },
    onDragEnd: () => {
      setDragKey(null);
      setOverKey(null);
    },
    className: `movableHeader${dragKey === key ? " dragging" : ""}${overKey && overKey === key && dragKey !== key ? " dropTarget" : ""}`
  });
  return headerProps;
}

export function ColumnMenu({ columns, state }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const { prefs, toggle, move, reset, isDefault, byKey } = state;

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (event.type === "keydown" ? event.key === "Escape" : ref.current && !ref.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const visibleCount = prefs.order.length - prefs.hidden.length;
  return (
    <div className="columnMenu" ref={ref}>
      <button type="button" className="columnMenuButton" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((value) => !value)} title={t("Show, hide and reorder columns")}>
        <Columns3 size={15} /><span>{t("Columns")}</span>
      </button>
      {open && (
        <div className="columnMenuPopover" role="group" aria-label={t("Table columns")}>
          <p className="columnMenuHint">{t("Drag the table headers to reorder.")}</p>
          {prefs.order.map((key, index) => {
            const column = byKey.get(key) || columns.find((entry) => entry.key === key);
            const hidden = prefs.hidden.includes(key);
            return (
              <div className="columnMenuRow" key={key}>
                <label>
                  <input type="checkbox" checked={!hidden} disabled={!hidden && visibleCount <= 1} onChange={() => toggle(key)} />
                  <span>{column?.label || key}</span>
                </label>
                <span className="columnMenuMove">
                  <button type="button" aria-label={t("Move {column} left", { column: column?.label || key })} disabled={index === 0} onClick={() => move(key, prefs.order[index - 1])}><ArrowUp size={13} /></button>
                  <button type="button" aria-label={t("Move {column} right", { column: column?.label || key })} disabled={index === prefs.order.length - 1} onClick={() => move(key, prefs.order[index + 1])}><ArrowDown size={13} /></button>
                </span>
              </div>
            );
          })}
          <button type="button" className="columnMenuReset" disabled={isDefault} onClick={reset}><RotateCcw size={13} />{t("Reset columns")}</button>
        </div>
      )}
    </div>
  );
}
