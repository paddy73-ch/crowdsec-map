import { Filter, Search } from "lucide-react";
import { t } from "../i18n/index.js";

const HONEYPOT_LEVELS = [
  ["show", t("All")],
  ["list", t("Map only")],
  ["nomap", t("List only")],
  ["all", t("None")]
];

export function LiveFilterBar({ filters, setFilters, options, resultCount, totalCount, honeypotMode = "show", setHoneypotMode, showHoneypot = false }) {
  const update = (field, value) => setFilters((current) => ({ ...current, [field]: value }));
  const activeCount = Object.values(filters).filter((value) => value && value !== "all").length;
  return (
    <section className="liveFilterBar" aria-label={t("Live attack filters")}>
      <label className="filterSearch"><Search size={16} /><input value={filters.query} onChange={(event) => update("query", event.target.value)} placeholder={t("Search IP, ASN, country or scenario")} /></label>
      <label><span>{t("Scenario")}</span><select value={filters.scenario} onChange={(event) => update("scenario", event.target.value)}><option value="all">{t("All scenarios")}</option>{options.scenarios.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label><span>{t("Country")}</span><select value={filters.country} onChange={(event) => update("country", event.target.value)}><option value="all">{t("All countries")}</option>{options.countries.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label><span>{t("Origin")}</span><select value={filters.origin} onChange={(event) => update("origin", event.target.value)}><option value="all">{t("All origins")}</option>{options.origins.map((value) => <option key={value}>{value}</option>)}</select></label>
      {showHoneypot && setHoneypotMode && (
        <label className="honeypotLevelSelect" title={t("All: honeypot hits in list, tiles, chart and map. Map only: purple dots on the map, hidden from list, tiles and chart. List only: in list, tiles and chart, no dots on the map. None: hidden everywhere.")}><span>{t("Show honeypot")}</span><select value={honeypotMode} onChange={(event) => setHoneypotMode(event.target.value)}>{HONEYPOT_LEVELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      )}
      <label><span>{t("Time range")}</span><select value={filters.age} onChange={(event) => update("age", event.target.value)}><option value="all">{t("All current alerts")}</option><option value="15m">{t("Last 15 minutes")}</option><option value="1h">{t("Last hour")}</option><option value="24h">{t("Last 24 hours")}</option></select></label>
      <div className="filterResult"><Filter size={15} /><strong>{resultCount}</strong><span>{t("of")} {totalCount}</span></div>
      <button type="button" className="clearFilters" disabled={!activeCount} onClick={() => setFilters({ query: "", country: "all", scenario: "all", origin: "all", age: "all" })}>{t("Clear")}{activeCount ? " " : ""}{activeCount ? `(${activeCount})` : ""}</button>
    </section>
  );
}
