import { Filter, Search } from "lucide-react";

export function LiveFilterBar({ filters, setFilters, options, resultCount, totalCount }) {
  const update = (field, value) => setFilters((current) => ({ ...current, [field]: value }));
  const activeCount = Object.values(filters).filter((value) => value && value !== "all").length;
  return (
    <section className="liveFilterBar" aria-label="Live attack filters">
      <label className="filterSearch"><Search size={16} /><input value={filters.query} onChange={(event) => update("query", event.target.value)} placeholder="Search IP, ASN, country or scenario" /></label>
      <label><span>Scenario</span><select value={filters.scenario} onChange={(event) => update("scenario", event.target.value)}><option value="all">All scenarios</option>{options.scenarios.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label><span>Country</span><select value={filters.country} onChange={(event) => update("country", event.target.value)}><option value="all">All countries</option>{options.countries.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label><span>Origin</span><select value={filters.origin} onChange={(event) => update("origin", event.target.value)}><option value="all">All origins</option>{options.origins.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label><span>Time range</span><select value={filters.age} onChange={(event) => update("age", event.target.value)}><option value="all">All current alerts</option><option value="15m">Last 15 minutes</option><option value="1h">Last hour</option><option value="24h">Last 24 hours</option></select></label>
      <div className="filterResult"><Filter size={15} /><strong>{resultCount}</strong><span>of {totalCount}</span></div>
      <button type="button" className="clearFilters" disabled={!activeCount} onClick={() => setFilters({ query: "", country: "all", scenario: "all", origin: "all", age: "all" })}>Clear {activeCount ? `(${activeCount})` : ""}</button>
    </section>
  );
}
