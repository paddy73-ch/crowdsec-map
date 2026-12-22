import { Fragment, useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Crosshair, Download, Globe2, Search, ShieldAlert, ShieldBan } from "lucide-react";
import { ScenarioLink } from "../components/ScenarioLink.jsx";
import { Metric } from "../components/Metrics.jsx";
import { demoHeaders } from "../lib/demoState.js";
import { actionFetch } from "../lib/actionFetch.js";
import { SortButton } from "../lib/tableSort.jsx";
import { DECISIONS_FILTER_STORAGE_KEY, DECISIONS_LIMIT_OPTIONS, DECISIONS_LIMIT_STORAGE_KEY } from "../lib/constants.js";
import { ColumnMenu, useColumnDrag, useTableColumns } from "../lib/tableColumns.jsx";
import { formatRelativeTime, isIpv4 } from "../lib/format.js";
import { SavedSearchesMenu, useSavedSearches } from "../components/SavedSearches.jsx";
import { addRecentSearch } from "../lib/savedSearches.js";
import { saveBlob, todayStamp } from "../lib/download.js";

// CrowdSec reports the scope as "Ip"; show it as "IP". Other scopes (Range, Country, ...) stay as reported.
function formatScope(scope) {
  if (!scope) return "IP";
  return String(scope).toLowerCase() === "ip" ? "IP" : scope;
}

const DECISION_COLUMNS = [
  { key: "value", label: "Value" },
  { key: "scope", label: "Scope" },
  { key: "country", label: "Country" },
  { key: "scenario", label: "Scenario / blocklist" },
  { key: "origin", label: "Origin" },
  { key: "duration", label: "Duration / until" },
];

function readStoredDecisionsFilter() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(DECISIONS_FILTER_STORAGE_KEY) || "{}");
    return {
      query: typeof stored.query === "string" ? stored.query : "",
      origin: typeof stored.origin === "string" ? stored.origin : ""
    };
  } catch {
    return { query: "", origin: "" };
  }
}

function readStoredDecisionsLimit() {
  try {
    const stored = Number(window.localStorage.getItem(DECISIONS_LIMIT_STORAGE_KEY));
    return DECISIONS_LIMIT_OPTIONS.includes(stored) ? stored : 50;
  } catch {
    return 50;
  }
}

const BAN_DURATION_OPTIONS = [["15m", "15 minutes"], ["1h", "1 hour"], ["4h", "4 hours"], ["24h", "24 hours"], ["7d", "7 days"]];

// Manual ban: IP, duration and reason, then a confirmation. The server refuses protected addresses.
function BanIpForm({ demo, onDone }) {
  const [ip, setIp] = useState("");
  const [duration, setDuration] = useState("24h");
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const submit = async () => {
    setBusy(true);
    setResult(null);
    try {
      const response = await actionFetch("/api/actions/ban", { body: { ip: ip.trim(), duration, reason: reason.trim() } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setResult({ ok: true, text: `${ip.trim()} banned for ${BAN_DURATION_OPTIONS.find(([value]) => value === duration)?.[1] || duration}.` });
      setIp("");
      setReason("");
      onDone();
    } catch (error) {
      setResult({ ok: false, text: error.message });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <div className="banIpPanel">
      <form className="whitelistAddForm" onSubmit={(event) => { event.preventDefault(); if (ip.trim()) setConfirming(true); }}>
        <input value={ip} onChange={(event) => { setIp(event.target.value); setConfirming(false); }} placeholder="IP address to ban, e.g. 203.0.113.7" aria-label="IP address to ban" spellCheck="false" />
        <select value={duration} onChange={(event) => setDuration(event.target.value)} aria-label="Ban duration">
          {BAN_DURATION_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <input value={reason} maxLength={120} onChange={(event) => setReason(event.target.value)} placeholder="Reason (optional)" aria-label="Ban reason" />
        {!confirming && <button type="submit" disabled={busy || !ip.trim()}>Ban IP</button>}
        {confirming && (
          <span className="whitelistConfirm">
            Ban {ip.trim()} for {BAN_DURATION_OPTIONS.find(([value]) => value === duration)?.[1]}?
            <button type="button" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
            <button type="button" className="danger" disabled={busy} onClick={submit}>{busy ? "Banning…" : "Confirm"}</button>
          </span>
        )}
      </form>
      {demo && <p className="whitelistDescription" role="note">Demo: banning is only simulated, nothing is sent to CrowdSec.</p>}
      {result && <p className={`eventActionResult ${result.ok ? "ok" : "error"}`} role="status">{result.text}</p>}
    </div>
  );
}

export function DecisionsView({ onSelectIp, refreshSeconds, refreshSignal, canBan = false, demoMode = false }) {
  const [banOpen, setBanOpen] = useState(false);
  const [decisions, setDecisions] = useState(null);
  // The filters stay until the user clears them: restored from localStorage after tab switches and reloads.
  const [initialFilter] = useState(readStoredDecisionsFilter);
  const [query, setQuery] = useState(initialFilter.query);
  const [appliedQuery, setAppliedQuery] = useState(initialFilter.query);
  const [originFilter, setOriginFilter] = useState(initialFilter.origin);
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState("");
  const [direction, setDirection] = useState("asc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Manual expand/collapse per IP group; groups stay collapsed until expanded.
  const [expanded, setExpanded] = useState({});
  // Page size: chosen by hand in the dropdown and remembered across tab switches and reloads.
  const [limit, setLimit] = useState(readStoredDecisionsLimit);
  const [searches, updateSearches] = useSavedSearches();
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    try {
      if (appliedQuery || originFilter) window.localStorage.setItem(DECISIONS_FILTER_STORAGE_KEY, JSON.stringify({ query: appliedQuery, origin: originFilter }));
      else window.localStorage.removeItem(DECISIONS_FILTER_STORAGE_KEY);
    } catch {
      // storage unavailable: the filter just won't survive a reload
    }
    updateSearches((value) => addRecentSearch(value, { query: appliedQuery, origin: originFilter }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- updateSearches is recreated on every render
  }, [appliedQuery, originFilter]);

  useEffect(() => {
    setExpanded({});
  }, [appliedQuery, originFilter]);

  const loadDecisions = useCallback(async (refresh = false) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      if (appliedQuery) params.set("search", appliedQuery);
      if (originFilter) params.set("origin", originFilter);
      if (sort) {
        params.set("sort", sort);
        params.set("direction", direction);
      }
      if (refresh) params.set("refresh", "1");
      const response = await fetch(`/api/decisions?${params}`, { headers: demoHeaders() });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setDecisions(payload);
      // Sync the offset from the server response; the page size stays as chosen by hand.
      setOffset(payload.offset ?? 0);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [appliedQuery, direction, limit, offset, originFilter, sort]);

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

  const applySavedSearch = (search) => {
    setOffset(0);
    setQuery(search.query);
    setAppliedQuery(search.query);
    setOriginFilter(search.origin);
  };

  // All decisions of the current search and origin filter as a JSON file (every decision, not only this page).
  const exportDecisions = async () => {
    setExportError("");
    try {
      const params = new URLSearchParams();
      if (appliedQuery) params.set("search", appliedQuery);
      if (originFilter) params.set("origin", originFilter);
      if (sort) {
        params.set("sort", sort);
        params.set("direction", direction);
      }
      const response = await fetch(`/api/export/decisions?${params}`, { headers: demoHeaders() });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `HTTP ${response.status}`);
      saveBlob(await response.blob(), `crowdsec-decisions-${todayStamp()}.json`);
    } catch (failure) {
      setExportError(failure.message);
    }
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

  const handleLimitChange = (event) => {
    const newLimit = Number(event.target.value);
    setLimit(newLimit);
    setOffset(0);
    try {
      window.localStorage.setItem(DECISIONS_LIMIT_STORAGE_KEY, String(newLimit));
    } catch {
      // storage unavailable: the page size just won't survive a reload
    }
  };

  const groups = decisions?.items.filter((item) => item.decisions && item.decisions.length > 1) || [];
  const allOpen = groups.length > 0 && groups.every((item) => Boolean(expanded[item.key]));
  const toggleAll = () => setExpanded(Object.fromEntries(groups.map((item) => [item.key, !allOpen])));

  const layout = useTableColumns("decisions", DECISION_COLUMNS);
  const headerProps = useColumnDrag(layout.move);

  // Cells of a flat decision row.
  const flatCell = (key, item) => {
    switch (key) {
      case "value": return <td><strong>{item.ip || item.value || "unknown"}</strong></td>;
      case "scope": return <td>{formatScope(item.scope)}</td>;
      case "country": return <td>{item.country || "??"}</td>;
      case "scenario": return <td title={item.scenario}><ScenarioLink value={item.scenario} /></td>;
      case "origin": return <td>{item.origin === "honeypot" ? <span className="originChip honeypot">honeypot</span> : item.origin || "unknown"}</td>;
      default: return <td title={item.until}>{item.duration || item.until || "active"}</td>;
    }
  };

  // Cells of an IP group row (one IP, one or more decisions).
  const groupCell = (key, item, { multiple, open, single, matchedCount }) => {
    switch (key) {
      case "value": return (
        <td>
          <strong>{item.ip || item.value || "unknown"}</strong>
          {multiple && (
            <button type="button" className="decisionExpand" aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${item.scenarioCount} scenarios of ${item.ip || item.value}`} onClick={(event) => { event.stopPropagation(); setExpanded((value) => ({ ...value, [item.key]: !open })); }}>
              {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          )}
        </td>
      );
      case "scope": return <td>{formatScope(item.scope)}</td>;
      case "country": return <td>{item.country || "??"}</td>;
      case "scenario": return multiple ? (
        <td title={item.decisions.map((entry) => entry.scenario).join("\n")}>
          <span className="decisionCount">{item.decisionCount} {item.decisionCount === 1 ? "scenario" : "scenarios"}</span>
          {!open && matchedCount < item.decisions.length ? ` · ${matchedCount} matching` : ""}
        </td>
      ) : <td title={single.scenario}><ScenarioLink value={single.scenario} /></td>;
      case "origin": return <td title={item.origins.join(", ")}>{item.origins.map((origin, index) => <Fragment key={origin}>{index > 0 && ", "}{origin === "honeypot" ? <span className="originChip honeypot">honeypot</span> : origin}</Fragment>)}</td>;
      default: return <td title={multiple ? "Longest duration of this address" : single.until}>{multiple ? item.longestDuration || "active" : single.duration || single.until || "active"}</td>;
    }
  };

  // Cells of an expanded child row; only scenario, origin and duration carry data.
  const childCell = (key, entry) => {
    switch (key) {
      case "scenario": return <td title={entry.scenario}><ScenarioLink value={entry.scenario} /></td>;
      case "origin": return <td>{entry.origin || "unknown"}</td>;
      case "duration": return <td title={entry.until}>{entry.duration || entry.until || "active"}</td>;
      default: return <td />;
    }
  };

  const sortHeader = (field, label) => (
    <SortButton label={label} active={sort === field} direction={direction} onClick={() => changeSort(field)} />
  );

  return (
    <section className="decisionsView">
      <div className="decisionsTop">
      <div className="decisionsControls">
        <form onSubmit={applySearch}>
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search, e.g. origin=capi or scenario=/http-.*/i" title="Field filters: value, scope, country, scenario, origin, duration, until. Regex: /pattern/i" />
          <button type="submit">Search</button>
        </form>
        <div className={`decisionsTools${canBan ? " withBan" : ""}`}>
          <SavedSearchesMenu state={searches} update={updateSearches} current={{ query: appliedQuery, origin: originFilter }} onApply={applySavedSearch} />
          <button type="button" className="exportToggle" title="Download all decisions of the current search as a JSON file" onClick={exportDecisions} disabled={!decisions}><Download size={16} /> Export</button>
          {canBan && <button type="button" className="banIpToggle" aria-expanded={banOpen} onClick={() => setBanOpen((value) => !value)}><ShieldBan size={16} /> Ban IP</button>}
        </div>
      </div>
      {exportError && <div className="warning">export: {exportError}</div>}
      {canBan && banOpen && <BanIpForm demo={demoMode} onDone={() => loadDecisions(true)} />}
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
          <>
          <div className="columnMenuBar"><ColumnMenu columns={DECISION_COLUMNS} state={layout} /></div>
          <table className="decisionsTable">
            <thead><tr>{layout.visible.map((column) => (
              <th key={column.key} {...headerProps(column.key)}>{sortHeader(column.key, column.label)}{column.key === "value" && groups.length > 0 && (
                <button type="button" className="decisionExpand decisionExpandAll" aria-label={allOpen ? "Collapse all addresses" : "Expand all addresses"} title={allOpen ? "Collapse all" : "Expand all"} onClick={toggleAll}>
                  {allOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
              )}</th>
            ))}</tr></thead>
            <tbody>
              {decisions.items.map((item) => {
                if (!item.decisions) {
                  return (
                    <tr className={isIpv4(item.ip) ? "clickableRow" : ""} key={item.id ?? item.ip} onClick={() => isIpv4(item.ip) && onSelectIp(item.ip)}>
                      {layout.visible.map((column) => <Fragment key={column.key}>{flatCell(column.key, item)}</Fragment>)}
                    </tr>
                  );
                }
                const multiple = item.decisions.length > 1;
                const open = multiple && Boolean(expanded[item.key]);
                const single = item.decisions[0];
                const matchedCount = item.decisions.filter((entry) => entry.matched).length;
                const context = { multiple, open, single, matchedCount };
                return [
                  <tr className={`decisionGroupRow${isIpv4(item.ip) ? " clickableRow" : ""}`} key={item.key} onClick={() => isIpv4(item.ip) && onSelectIp(item.ip)}>
                    {layout.visible.map((column) => <Fragment key={column.key}>{groupCell(column.key, item, context)}</Fragment>)}
                  </tr>,
                  ...(open ? item.decisions.map((entry, index) => (
                    <tr className={`decisionChildRow${entry.matched ? " matched" : " unmatched"}`} key={`${item.key}-${entry.id ?? index}`}>
                      {layout.visible.map((column) => <Fragment key={column.key}>{childCell(column.key, entry)}</Fragment>)}
                    </tr>
                  )) : [])
                ];
              })}
            </tbody>
          </table>
          </>
        )}
      </div>

      <footer className="decisionsPager">
        <label className="decisionsPagerLimit">
          <span>IPs per page</span>
          <select value={limit} onChange={handleLimitChange} disabled={loading} aria-label="IPs per page">
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={200}>200</option>
          </select>
        </label>
        <span>Cached {formatRelativeTime(decisions?.cachedAt)}</span>
        <div>
          <button type="button" disabled={offset === 0 || loading} onClick={() => setOffset((value) => Math.max(0, value - limit))}>Previous</button>
          <strong>{decisions?.offset !== undefined ? decisions.offset + 1 : offset + 1}–{Math.min((decisions?.offset ?? offset) + limit, decisions?.groupCount || 0)} of {decisions?.groupCount || 0}</strong>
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
