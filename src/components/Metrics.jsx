import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { EMPTY_RANK_ITEMS, RANK_MODES, RANK_MODE_STORAGE_PREFIX } from "../lib/constants.js";
import { groupCounts } from "../lib/events.js";
import { readStoredRankMode } from "../lib/storage.js";
import { formatRelativeTime } from "../lib/format.js";
import { t } from "../i18n/index.js";

const METRIC_PAGE_SIZE = 50;

export function Metric({ icon, label, value, onClick }) {
  const content = (
    <>
      {React.cloneElement(icon, { size: 18 })}
      <span>{label}</span>
      <strong>{value}</strong>
    </>
  );
  return onClick ? <button type="button" className="metric metricButton" onClick={onClick} title={t("Open {label}", { label })}>{content}</button> : <div className="metric">{content}</div>;
}

export function MetricDrilldownModal({ data, initialMode, onClose, onSelectIp }) {
  const [mode, setMode] = useState(initialMode);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [alertFilter, setAlertFilter] = useState(null);
  const alerts = data?.alerts || EMPTY_RANK_ITEMS;
  const bans = data?.activeBans || EMPTY_RANK_ITEMS;
  const grouped = useMemo(() => ({ countries: groupCounts(alerts, "country"), scenarios: groupCounts(alerts, "scenario") }), [alerts]);
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (mode === "bans") {
      return bans.filter((item) => [item.ip, item.country, item.scenario, item.duration].some((value) => String(value || "").toLowerCase().includes(needle)));
    }
    if (mode === "countries" || mode === "scenarios") {
      return grouped[mode].filter((item) => item.label.toLowerCase().includes(needle));
    }
    return alerts.filter((item) => {
      if (alertFilter && String(item[alertFilter.field] || "unknown") !== alertFilter.value) return false;
      return [item.ip, item.country, item.scenario, item.createdAt].some((value) => String(value || "").toLowerCase().includes(needle));
    });
  }, [alertFilter, alerts, bans, grouped, mode, query]);
  const pageCount = Math.max(1, Math.ceil(rows.length / METRIC_PAGE_SIZE));
  const visibleRows = rows.slice(page * METRIC_PAGE_SIZE, (page + 1) * METRIC_PAGE_SIZE);

  useEffect(() => {
    setPage(0);
  }, [mode, query, alertFilter]);

  useEffect(() => {
    const closeOnEscape = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const openGroup = (field, value) => {
    setAlertFilter({ field, value });
    setMode("alerts");
    setQuery("");
  };

  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="ipModal metricModal" role="dialog" aria-modal="true" aria-labelledby="metric-detail-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div><h3 id="metric-detail-title">{t("Live security details")}</h3><p>{t("{count} matching entries · {source}", { count: rows.length, source: data?.source || t("unknown") })}</p></div>
          <button type="button" onClick={onClose} title={t("Close")} aria-label={t("Close")}><X size={18} /></button>
        </header>
        <div className="metricModalToolbar">
          <div className="segmented wide" role="group" aria-label={t("Metric detail mode")}>
            {[['bans', t("Active Bans")], ['alerts', t("Current Alerts")], ['countries', t("Countries")], ['scenarios', t("Scenarios")]].map(([value, label]) => (
              <button type="button" className={mode === value ? "active" : ""} key={value} onClick={() => { setMode(value); setAlertFilter(null); }}>{label}</button>
            ))}
          </div>
          <label className="metricSearch"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search IP, country or scenario")} /></label>
        </div>
        {alertFilter && <button type="button" className="filterChip" onClick={() => setAlertFilter(null)}>{alertFilter.value} <X size={13} /></button>}
        <div className="metricResultList">
          {visibleRows.map((item, index) => {
            if (mode === "countries" || mode === "scenarios") {
              return <button type="button" className="metricResultRow groupResult" key={item.label} onClick={() => openGroup(mode === "countries" ? "country" : "scenario", item.label)}><strong>{item.label || "unknown"}</strong><span>{item.count} {t("log events")}</span></button>;
            }
            const ip = item.ip || item.value || "";
            return <button type="button" className="metricResultRow" key={`${item.id || ip}-${index}`} onClick={() => ip && onSelectIp(ip)} disabled={!ip}><time>{formatRelativeTime(item.createdAt)}</time><strong>{ip || t("No IP")}</strong><span>{item.country || "??"}</span><span title={item.scenario}>{item.scenario || "unknown"}</span>{mode === "bans" ? <em>{item.duration || "active"}</em> : <em>{t("{count} events", { count: item.count || 1 })}</em>}</button>;
          })}
          {visibleRows.length === 0 && <p className="metricEmpty">{t("No matching entries.")}</p>}
        </div>
        <footer className="metricPager"><button type="button" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>{t("Previous")}</button><span>{t("Page {page} / {pages}", { page: page + 1, pages: pageCount })}</span><button type="button" disabled={page + 1 >= pageCount} onClick={() => setPage((value) => value + 1)}>{t("Next")}</button></footer>
      </section>
    </div>
  );
}

export function Panel({ rankings, initialMode, storageKey, wide = false }) {
  const [mode, setMode] = useState(() => readStoredRankMode(storageKey, initialMode));
  const [, setVisibleCount] = useState(Number.POSITIVE_INFINITY);
  const panelRef = useRef(null);
  const headerRef = useRef(null);
  const measureRef = useRef(null);
  const items = rankings[mode] || EMPTY_RANK_ITEMS;
  const isBanMode = mode === "bans";
  const max = Math.max(...items.map((item) => item.count), 1);
  const visibleItems = items;

  useEffect(() => {
    window.localStorage.setItem(`${RANK_MODE_STORAGE_PREFIX}:${storageKey}`, mode);
  }, [mode, storageKey]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const header = headerRef.current;
    const measure = measureRef.current;
    if (!panel || !header || !measure) {
      return undefined;
    }

    const updateVisibleCount = () => {
      const rows = [...measure.querySelectorAll(".rankRow")];
      if (rows.length === 0) {
        setVisibleCount(Number.POSITIVE_INFINITY);
        return;
      }

      const panelStyles = window.getComputedStyle(panel);
      const listStyles = window.getComputedStyle(measure);
      const panelPadding = parseFloat(panelStyles.paddingTop) + parseFloat(panelStyles.paddingBottom);
      const listGap = parseFloat(listStyles.rowGap || listStyles.gap || 0);
      const headerBottom = header.offsetHeight + parseFloat(window.getComputedStyle(header).marginBottom || 0);
      const rowHeight = Math.max(...rows.map((row) => row.offsetHeight));
      const available = panel.clientHeight - panelPadding - headerBottom - 30;
      const possible = Math.floor((available + listGap) / (rowHeight + listGap));

      if (rows.length * rowHeight + Math.max(0, rows.length - 1) * listGap <= available) {
        setVisibleCount(Number.POSITIVE_INFINITY);
        return;
      }

      setVisibleCount(Math.max(1, possible));
    };

    updateVisibleCount();
    const observer = new ResizeObserver(updateVisibleCount);
    observer.observe(panel);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [items]);

  return (
    <section className={wide ? "panel panelWide" : "panel"} ref={panelRef}>
      <div className="panelHeader" ref={headerRef}>
        <div className="rankSwitch" role="group" aria-label={t("Ranking mode")}>
          {RANK_MODES.map(([value, label]) => (
            <button
              type="button"
              className={mode === value ? "active" : ""}
              key={value}
              onClick={() => setMode(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="rankList">
        {items.length === 0 && <p className="empty">{t("No data yet")}</p>}
        {visibleItems.map((item) => (
          <div className={isBanMode ? "rankRow banRow" : "rankRow"} key={item.label}>
            <span title={item.label}>{item.label}</span>
            {isBanMode ? (
              <em title={item.detail || item.meta || ""}>{item.meta || item.detail || t("active")}</em>
            ) : (
              <>
                <div className="bar"><i style={{ width: `${Math.max(8, (item.count / max) * 100)}%` }} /></div>
                <strong>{item.count}</strong>
              </>
            )}
          </div>
        ))}
      </div>
      <div className="rankList rankMeasure" ref={measureRef} aria-hidden="true">
        {items.map((item) => (
          <div className={isBanMode ? "rankRow banRow" : "rankRow"} key={`${item.label}-measure`}>
            <span>{item.label}</span>
            {isBanMode ? (
              <em>{item.meta || item.detail || t("active")}</em>
            ) : (
              <>
                <div className="bar"><i style={{ width: `${Math.max(8, (item.count / max) * 100)}%` }} /></div>
                <strong>{item.count}</strong>
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
