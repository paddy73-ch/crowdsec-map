import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { t } from "../i18n/index.js";
import { isIpAddress } from "./ipAddress.js";

function readStoredTableSort(storageKey, columns) {
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey) || "null");
    if (stored && columns.some((column) => column.key === stored.key) && (stored.direction === "asc" || stored.direction === "desc")) {
      return stored;
    }
  } catch {
    // Storage unavailable or invalid: fall back to the default order.
  }
  return null;
}

function toTableSortValue(column, item) {
  const raw = column.value(item);
  if (column.type === "number") {
    const number = Number(raw);
    return raw !== "" && raw != null && Number.isFinite(number) ? number : null;
  }
  if (column.type === "time") {
    const time = raw ? new Date(raw).getTime() : NaN;
    return Number.isFinite(time) ? time : null;
  }
  if (column.type === "ip") {
    const text = String(raw || "").trim();
    const parts = text.split(".");
    if (parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part))) {
      return parts.reduce((total, part) => total * 256 + Number(part), 0);
    }
    // IPv6 sorts after every IPv4 address, in numeric order.
    if (isIpAddress(text)) {
      const [head, tail = ""] = text.split("::");
      const left = head ? head.split(":") : [];
      const right = tail ? tail.split(":") : [];
      const groups = text.includes("::") ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
      return 2 ** 32 + groups.reduce((total, group) => total * 65536 + parseInt(group, 16), 0);
    }
  }
  const text = raw == null ? "" : String(raw).trim();
  return text || null;
}

export function sortTableItems(items, sort, columns) {
  const column = sort && columns.find((entry) => entry.key === sort.key);
  if (!column) {
    return items;
  }
  const factor = sort.direction === "asc" ? 1 : -1;
  return items
    .map((item, index) => ({ item, index, value: toTableSortValue(column, item) }))
    .sort((a, b) => {
      // Missing values always go last, regardless of direction.
      if (a.value == null || b.value == null) {
        if (a.value == null && b.value == null) {
          return a.index - b.index;
        }
        return a.value == null ? 1 : -1;
      }
      let result;
      if (typeof a.value === "number" && typeof b.value === "number") {
        result = a.value - b.value;
      } else if (typeof a.value === "number" || typeof b.value === "number") {
        // Mixed IPv4 / non-IPv4 values: IPv4 addresses first.
        result = typeof a.value === "number" ? -1 : 1;
      } else {
        result = a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: "base" });
      }
      return result === 0 ? a.index - b.index : result * factor;
    })
    .map((entry) => entry.item);
}

export function useTableSort(storageKey, columns) {
  const [sort, setSort] = useState(() => readStoredTableSort(storageKey, columns));

  useEffect(() => {
    try {
      if (sort) {
        window.localStorage.setItem(storageKey, JSON.stringify(sort));
      } else {
        window.localStorage.removeItem(storageKey);
      }
    } catch {
      // Ignore storage errors; sorting still works for this session.
    }
  }, [sort, storageKey]);

  const toggleSort = useCallback((column) => {
    setSort((current) => {
      if (current?.key === column.key) {
        return { key: column.key, direction: current.direction === "asc" ? "desc" : "asc" };
      }
      // Same as the Decisions table: a new column always starts ascending.
      return { key: column.key, direction: "asc" };
    });
  }, []);

  return [sort, toggleSort];
}

// Shared sort button for table headers; the Decisions table is the reference look and behaviour.
export function SortButton({ label, active, direction, onClick }) {
  return (
    <button type="button" className={`tableSortButton${active ? " active" : ""}`} onClick={onClick} aria-label={t("Sort by {label}", { label })}>
      <span>{label}</span>
      {active && (direction === "asc" ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
    </button>
  );
}

export function SortableHeader({ column, label = column.label, sort, onSort, headerProps }) {
  const active = sort?.key === column.key;
  return (
    <th {...headerProps} aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>
      <SortButton
        label={label}
        active={active}
        direction={sort?.direction}
        onClick={(event) => {
          event.stopPropagation();
          onSort(column);
        }}
      />
    </th>
  );
}
