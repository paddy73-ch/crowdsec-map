import { Filter, Minus, Plus, Search } from "lucide-react";
import { t } from "../i18n/index.js";

const HONEYPOT_LEVELS = [
  ["show", t("All")],
  ["list", t("Map only")],
  ["nomap", t("List only")],
  ["all", t("None")]
];

const DEFAULT_FILTERS = { query: "", country: "all", scenario: "all", origin: "all", age: "24h", hours: null };

function hoursLabel(hours) {
  return hours >= 48 ? t("{count} days", { count: Math.ceil(hours / 24) }) : hours === 1 ? t("1 hour") : t("{count} hours", { count: hours });
}

export function LiveFilterBar({ spanHours = 24, filters, setFilters, options, resultCount, totalCount, honeypotMode = "show", setHoneypotMode, showHoneypot = false }) {
  const update = (field, value) => setFilters((current) => ({ ...current, [field]: value }));
  // The defaults (24 hours, slider at its end) do not count as an active filter.
  const activeCount = ["query", "country", "scenario", "origin"].filter((field) => filters[field] && filters[field] !== "all").length + (filters.age !== "24h" ? 1 : 0) + (filters.hours ? 1 : 0);
  const sliderMax = filters.age === "all" ? spanHours : 24;
  const showSlider = (filters.age === "24h" || filters.age === "all") && sliderMax > 1;
  const sliderValue = Math.min(filters.hours || sliderMax, sliderMax);
  const setHours = (value) => update("hours", value >= sliderMax ? null : Math.max(1, value));
  return (
    <section className="liveFilterBar" aria-label={t("Live attack filters")}>
      <label className="filterSearch"><Search size={16} /><input value={filters.query} onChange={(event) => update("query", event.target.value)} placeholder={t("Search IP, ASN, country or scenario")} /></label>
      <label><span>{t("Scenario")}</span><select value={filters.scenario} onChange={(event) => update("scenario", event.target.value)}><option value="all">{t("All scenarios")}</option>{options.scenarios.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label><span>{t("Country")}</span><select value={filters.country} onChange={(event) => update("country", event.target.value)}><option value="all">{t("All countries")}</option>{options.countries.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label><span>{t("Origin")}</span><select value={filters.origin} onChange={(event) => update("origin", event.target.value)}><option value="all">{t("All origins")}</option>{options.origins.map((value) => <option key={value}>{value}</option>)}</select></label>
      {showHoneypot && setHoneypotMode && (
        <label className="honeypotLevelSelect" title={t("All: honeypot hits in list, tiles, chart and map. Map only: purple dots on the map, hidden from list, tiles and chart. List only: in list, tiles and chart, no dots on the map. None: hidden everywhere.")}><span>{t("Show honeypot")}</span><select value={honeypotMode} onChange={(event) => setHoneypotMode(event.target.value)}>{HONEYPOT_LEVELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      )}
      <label><span>{t("Time range")}</span><select value={filters.age} onChange={(event) => setFilters((current) => ({ ...current, age: event.target.value, hours: null }))}><option value="15m">{t("Last 15 minutes")}</option><option value="1h">{t("Last hour")}</option><option value="24h">{t("Last 24 hours")}</option><option value="all">{t("All current alerts")}</option></select></label>
      <div className="filterResult"><Filter size={15} /><strong>{resultCount}</strong><span>{t("of")} {totalCount}</span></div>
      <button type="button" className="clearFilters" disabled={!activeCount} onClick={() => setFilters(DEFAULT_FILTERS)}>{t("Clear")}{activeCount ? " " : ""}{activeCount ? `(${activeCount})` : ""}</button>
      {showSlider && (
        <div className="hourSlider">
          <strong>{t("Last {count} hours", { count: sliderValue })}</strong>
          <div className="hourSliderRow">
            <button type="button" aria-label={t("One hour less")} disabled={sliderValue <= 1} onClick={() => setHours(sliderValue - 1)}><Minus size={14} /></button>
            <input type="range" min="1" max={sliderMax} step="1" value={sliderValue} aria-label={t("Hours back")} onChange={(event) => setHours(Number(event.target.value))} />
            <button type="button" aria-label={t("One hour more")} disabled={sliderValue >= sliderMax} onClick={() => setHours(sliderValue + 1)}><Plus size={14} /></button>
          </div>
          <div className="hourSliderEnds"><span>{hoursLabel(1)}</span><span>{hoursLabel(sliderMax)}</span></div>
        </div>
      )}
    </section>
  );
}
