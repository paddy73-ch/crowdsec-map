import { useCallback, useEffect, useState } from "react";
import { Crosshair, Globe2, Search, ShieldAlert } from "lucide-react";
import { Metric } from "../components/Metrics.jsx";
import { SortButton } from "../lib/tableSort.jsx";
import { formatRelativeTime, isIpv4 } from "../lib/format.js";

export function DecisionsView({ onSelectIp, refreshSeconds, refreshSignal }) {
  const [decisions, setDecisions] = useState(null);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [originFilter, setOriginFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState("");
  const [direction, setDirection] = useState("asc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDecisions = useCallback(async (refresh = false) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "50", offset: String(offset) });
      if (appliedQuery) params.set("search", appliedQuery);
      if (originFilter) params.set("origin", originFilter);
      if (sort) {
        params.set("sort", sort);
        params.set("direction", direction);
      }
      if (refresh) params.set("refresh", "1");
      const response = await fetch(`/api/decisions?${params}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setDecisions(payload);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [appliedQuery, direction, offset, originFilter, sort]);

  useEffect(() => {
    loadDecisions();
  }, [loadDecisions]);

  useEffect(() => {
    const interval = window.setInterval(() => loadDecisions(), refreshSeconds * 1000);
    return () => window.clearInterval(interval);
  }, [loadDecisions, refreshSeconds]);

  useEffect(() => {
    if (refreshSignal > 0) loadDecisions(true);
  }, [loadDecisions, refreshSignal]);

  const applySearch = (event) => {
    event.preventDefault();
    setOffset(0);
    setAppliedQuery(query.trim());
  };

  const toggleOrigin = (key) => {
    setOffset(0);
    setOriginFilter((value) => value === key ? "" : key);
  };

  const changeSort = (field) => {
    setOffset(0);
    if (sort === field) {
      setDirection((value) => value === "asc" ? "desc" : "asc");
    } else {
      setSort(field);
      setDirection("asc");
    }
  };

  const sortHeader = (field, label) => (
    <SortButton label={label} active={sort === field} direction={direction} onClick={() => changeSort(field)} />
  );

  return (
    <section className="decisionsView">
      <div className="decisionsControls">
        <form onSubmit={applySearch}>
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search, e.g. origin=capi or scenario=/http-.*/i" title="Field filters: value, scope, country, scenario, origin, duration, until. Regex: /pattern/i" />
          <button type="submit">Search</button>
        </form>
      </div>

      <div className="decisionsSummary">
        <Metric icon={<ShieldAlert />} label="All Decisions" value={decisions?.total || 0} />
        <Metric icon={<Search />} label="Matching" value={decisions?.matched || 0} />
        <Metric icon={<Globe2 />} label="Countries" value={decisions?.countries || 0} />
        <Metric icon={<Crosshair />} label="Scenarios" value={decisions?.scenarios || 0} />
      </div>

      <DecisionBlockedIpSummary total={decisions?.uniqueBlockedIps || 0} origins={decisions?.blockedIpsByOrigin || []} activeOrigin={originFilter} onToggle={toggleOrigin} />

      <div className="decisionRankingStrip">
        <DecisionRanks title="Top scenarios" items={decisions?.topScenarios || []} />
        <DecisionRanks title="Top countries" items={decisions?.topCountries || []} />
        <DecisionRanks title="Top origins" items={decisions?.topOrigins || []} />
      </div>

      <div className="decisionsTableWrap">
        {error && <div className="warning">decisions: {error}</div>}
        {!error && loading && !decisions && <div className="modalLoading">Loading CrowdSec enforcement decisions...</div>}
        {!error && decisions && (
          <table className="decisionsTable">
            <thead><tr><th>{sortHeader("value", "Value")}</th><th>{sortHeader("scope", "Scope")}</th><th>{sortHeader("country", "Country")}</th><th>{sortHeader("scenario", "Scenario / blocklist")}</th><th>{sortHeader("origin", "Origin")}</th><th>{sortHeader("duration", "Duration / until")}</th></tr></thead>
            <tbody>
              {decisions.items.map((item) => (
                <tr className={isIpv4(item.ip) ? "clickableRow" : ""} key={item.id} onClick={() => isIpv4(item.ip) && onSelectIp(item.ip)}>
                  <td><strong>{item.ip || item.value || "unknown"}</strong></td>
                  <td>{item.scope || "Ip"}</td>
                  <td>{item.country || "??"}</td>
                  <td title={item.scenario}>{item.scenario || "unknown"}</td>
                  <td>{item.origin || "unknown"}</td>
                  <td title={item.until}>{item.duration || item.until || "active"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <footer className="decisionsPager">
        <span>Cached {formatRelativeTime(decisions?.cachedAt)} · 50 per page</span>
        <div>
          <button type="button" disabled={offset === 0 || loading} onClick={() => setOffset((value) => Math.max(0, value - 50))}>Previous</button>
          <strong>{offset + 1}–{Math.min(offset + 50, decisions?.matched || 0)} of {decisions?.matched || 0}</strong>
          <button type="button" disabled={decisions?.nextOffset == null || loading} onClick={() => setOffset(decisions.nextOffset)}>Next</button>
        </div>
      </footer>
    </section>
  );
}

function DecisionBlockedIpSummary({ total, origins, activeOrigin, onToggle }) {
  return (
    <section className="decisionBlockedIpSummary" aria-label="Blocked IP address summary">
      <Metric icon={<ShieldAlert />} label="Blocked IP addresses" value={total} />
      <div className="decisionBlockedIpOrigins" aria-label="Blocked IP addresses by decision origin">
        {origins.map((origin) => (
          <button type="button" className={`decisionOrigin decisionOrigin--${origin.key}${activeOrigin === origin.key ? " active" : ""}`} key={origin.key} aria-pressed={activeOrigin === origin.key} title={activeOrigin === origin.key ? "Click to clear the origin filter" : `Show only ${origin.label} decisions`} onClick={() => onToggle(origin.key)}>
            <span>{origin.label}</span><strong>{origin.count}</strong>
          </button>
        ))}
        {!origins.length && <span className="decisionOriginEmpty">No IP decisions</span>}
      </div>
    </section>
  );
}

function DecisionRanks({ title, items }) {
  return (
    <div><strong>{title}</strong><span>{items.slice(0, 5).map((item) => `${item.label} ${item.count}`).join(" · ") || "No data"}</span></div>
  );
}
