import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { MAX_TIMELINE_COLUMNS, MAX_TIMELINE_ROWS, TIMELINE_ROWS_STORAGE_KEY } from "../lib/constants.js";
import { getAgeClass } from "./mapGeometry.js";
import { compactTimelineAttacks } from "../lib/events.js";
import { readStoredTimelineRows } from "../lib/storage.js";
import { formatTime } from "../lib/format.js";
import { t, tp } from "../i18n/index.js";

const TIMELINE_MIN_CARD_WIDTH = 132;

const TIMELINE_GAP = 10;

export function Timeline({ attacks, error, onSelectGroup }) {
  const recent = useMemo(() => compactTimelineAttacks(attacks), [attacks]);
  const [visibleRows, setVisibleRows] = useState(readStoredTimelineRows);
  const [visibleColumns, setVisibleColumns] = useState(MAX_TIMELINE_COLUMNS);
  const timelineRef = useRef(null);
  const availableRows = recent.length > 0
    ? Math.max(1, Math.min(MAX_TIMELINE_ROWS, Math.ceil(recent.length / visibleColumns)))
    : visibleRows;
  const safeVisibleRows = Math.min(visibleRows, availableRows);
  const visibleLimit = visibleColumns * safeVisibleRows;
  const visibleItems = recent.slice(0, visibleLimit);
  const canExpand = recent.length > visibleLimit && safeVisibleRows < MAX_TIMELINE_ROWS;
  const canCollapse = safeVisibleRows > 1;

  useLayoutEffect(() => {
    const timeline = timelineRef.current;
    if (!timeline) {
      return undefined;
    }

    const updateVisibleColumns = () => {
      const rect = timeline.getBoundingClientRect();
      const availableWidth = Math.max(0, Math.min(timeline.clientWidth, window.innerWidth - rect.left));
      const columns = Math.floor((availableWidth + TIMELINE_GAP) / (TIMELINE_MIN_CARD_WIDTH + TIMELINE_GAP));
      setVisibleColumns(Math.max(1, Math.min(MAX_TIMELINE_COLUMNS, columns)));
    };

    updateVisibleColumns();
    const observer = new ResizeObserver(updateVisibleColumns);
    observer.observe(timeline);
    window.addEventListener("resize", updateVisibleColumns);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateVisibleColumns);
    };
  }, []);

  useEffect(() => {
    if (visibleRows !== safeVisibleRows) {
      setVisibleRows(safeVisibleRows);
    }
  }, [safeVisibleRows, visibleRows]);

  useEffect(() => {
    window.localStorage.setItem(TIMELINE_ROWS_STORAGE_KEY, String(safeVisibleRows));
  }, [safeVisibleRows]);

  return (
    <div className={`timelineDock ${(canExpand || canCollapse) ? "hasTimelineControls" : ""}`}>
      <footer
        className={`timeline timelineRows${safeVisibleRows}`}
        ref={timelineRef}
        style={{ "--timeline-columns": visibleColumns }}
      >
        {error && <div className="warning">{error}</div>}
        {visibleItems.map((attack) => (
          <article className={`${getAgeClass(attack.createdAt)} clickable`} key={`${attack.id}-timeline`} role="button" tabIndex={0} onClick={() => onSelectGroup(attack)} onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && onSelectGroup(attack)}>
            <span>{formatTime(attack.createdAt)}</span>
            <strong title={attack.ip}>{attack.ip || "unknown"}</strong>
            <p title={attack.scenario}>
              {attack.country} · {tp("{count} alert", "{count} alerts", attack.totalCount)} · {attack.scenario}
            </p>
          </article>
        ))}
      </footer>
      {(canExpand || canCollapse) && (
        <div className="timelineControls" aria-label={t("Timeline rows")}>
          <button
            type="button"
            onClick={() => setVisibleRows((rows) => Math.min(MAX_TIMELINE_ROWS, rows + 1))}
            disabled={!canExpand}
            title={t("Show more timeline rows")}
            aria-label={t("Show more timeline rows")}
          >
            <ChevronUp size={16} />
          </button>
          <button
            type="button"
            onClick={() => setVisibleRows((rows) => Math.max(1, rows - 1))}
            disabled={!canCollapse}
            title={t("Show fewer timeline rows")}
            aria-label={t("Show fewer timeline rows")}
          >
            <ChevronDown size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
