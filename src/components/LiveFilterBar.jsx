import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, Filter, Minus, Plus, Search } from "lucide-react";
import { MAX_SLIDER_HOURS } from "../lib/ageFilter.js";
import { t } from "../i18n/index.js";

const HONEYPOT_LEVELS = [
  ["show", t("All")],
  ["list", t("Map only")],
  ["nomap", t("List only")],
  ["all", t("None")]
];

const DEFAULT_FILTERS = { query: "", country: "all", scenario: "all", origin: "all", age: "24h", hours: null };
const AGE_CHOICES = [["15m", t("Last 15 minutes")], ["1h", t("Last hour")], ["24h", t("Last 24 hours")], ["all", t("All current alerts")]];

function hoursText(hours) {
  return hours === 1 ? t("Last hour") : t("Last {count} hours", { count: hours });
}

function ageLabel(filters) {
  if (filters.age === "hours") return hoursText(filters.hours);
  return (AGE_CHOICES.find(([value]) => value === filters.age) || AGE_CHOICES[3])[1];
}

// Time range: looks like the neighbouring selects, opens a small menu with the fixed choices and the hour slider.
function TimeRangeMenu({ filters, setFilters }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  // Keep the menu fully inside the screen, whichever column the field sits in: start at the field's left edge, shift left when it would run off the right edge.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const root = rootRef.current;
    if (!open || !menu || !root) return;
    const margin = 8;
    const width = menu.offsetWidth;
    const wanted = Math.min(root.getBoundingClientRect().left, document.documentElement.clientWidth - margin - width);
    menu.style.left = `${Math.max(margin, wanted) - root.getBoundingClientRect().left}px`;
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => { if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false); };
    const onKey = (event) => { if (event.key === "Escape") { setOpen(false); buttonRef.current?.focus(); } };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const choose = (age) => { setFilters((current) => ({ ...current, age, hours: null })); setOpen(false); };
  const sliderValue = filters.age === "hours" ? filters.hours : filters.age === "24h" ? 24 : filters.age === "1h" ? 1 : null;
  const setHours = (value) => {
    const hours = Math.min(MAX_SLIDER_HOURS, Math.max(1, value));
    setFilters((current) => ({ ...current, age: hours === 24 ? "24h" : "hours", hours: hours === 24 ? null : hours }));
  };
  const shown = sliderValue || 24;
  return (
    <div className="timeRange" ref={rootRef}>
      <span>{t("Time range")}</span>
      <button type="button" ref={buttonRef} className="timeRangeButton" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((value) => !value)}><span>{ageLabel(filters)}</span><ChevronDown size={14} /></button>
      {open && (
        <div className="timeRangeMenu" ref={menuRef} role="group" aria-label={t("Time range")}>
          {AGE_CHOICES.map(([value, label]) => <button type="button" key={value} className={filters.age === value ? "active" : ""} aria-pressed={filters.age === value} onClick={() => choose(value)}>{label}</button>)}
          <div className="hourSlider">
            <strong>{hoursText(shown)}</strong>
            <div className="hourSliderRow">
              <button type="button" aria-label={t("One hour less")} disabled={shown <= 1} onClick={() => setHours(shown - 1)}><Minus size={14} /></button>
              <input type="range" min="1" max={MAX_SLIDER_HOURS} step="1" value={shown} aria-label={t("Hours back")} onChange={(event) => setHours(Number(event.target.value))} />
              <button type="button" aria-label={t("One hour more")} disabled={shown >= MAX_SLIDER_HOURS} onClick={() => setHours(shown + 1)}><Plus size={14} /></button>
            </div>
            <div className="hourSliderEnds"><span>{t("1 hour")}</span><span>{t("{count} hours", { count: MAX_SLIDER_HOURS })}</span></div>
          </div>
        </div>
      )}
    </div>
  );
}

export function LiveFilterBar({ filters, setFilters, options, resultCount, totalCount, honeypotMode = "show", setHoneypotMode, showHoneypot = false }) {
  const update = (field, value) => setFilters((current) => ({ ...current, [field]: value }));
  // The default (last 24 hours) does not count as an active filter.
  const activeCount = ["query", "country", "scenario", "origin"].filter((field) => filters[field] && filters[field] !== "all").length + (filters.age !== "24h" ? 1 : 0);
  return (
    <section className="liveFilterBar" aria-label={t("Live attack filters")}>
      <label className="filterSearch"><Search size={16} /><input value={filters.query} onChange={(event) => update("query", event.target.value)} placeholder={t("Search IP, ASN, country or scenario")} /></label>
      <label><span>{t("Scenario")}</span><select value={filters.scenario} onChange={(event) => update("scenario", event.target.value)}><option value="all">{t("All scenarios")}</option>{options.scenarios.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label><span>{t("Country")}</span><select value={filters.country} onChange={(event) => update("country", event.target.value)}><option value="all">{t("All countries")}</option>{options.countries.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label><span>{t("Origin")}</span><select value={filters.origin} onChange={(event) => update("origin", event.target.value)}><option value="all">{t("All origins")}</option>{options.origins.map((value) => <option key={value}>{value}</option>)}</select></label>
      {showHoneypot && setHoneypotMode && (
        <label className="honeypotLevelSelect" title={t("All: honeypot hits in list, tiles, chart and map. Map only: purple dots on the map, hidden from list, tiles and chart. List only: in list, tiles and chart, no dots on the map. None: hidden everywhere.")}><span>{t("Show honeypot")}</span><select value={honeypotMode} onChange={(event) => setHoneypotMode(event.target.value)}>{HONEYPOT_LEVELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      )}
      <TimeRangeMenu filters={filters} setFilters={setFilters} />
      <div className="filterResult"><Filter size={15} /><strong>{resultCount}</strong><span>{t("of")} {totalCount}</span></div>
      <button type="button" className="clearFilters" disabled={!activeCount} onClick={() => setFilters(DEFAULT_FILTERS)}>{t("Clear")}{activeCount ? " " : ""}{activeCount ? `(${activeCount})` : ""}</button>
    </section>
  );
}
