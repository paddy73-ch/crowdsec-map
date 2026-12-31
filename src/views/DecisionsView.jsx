import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { OwnDeviceChip, findOwnDevice, ownDeviceName, useOwnDevices } from "../lib/ownDevices.jsx";
import { ChevronDown, ChevronRight, Crosshair, Download, Globe2, Search, ShieldAlert, ShieldBan } from "lucide-react";
import { ScenarioLink } from "../components/ScenarioLink.jsx";
import { Metric } from "../components/Metrics.jsx";
import { demoHeaders } from "../lib/demoState.js";
import { actionFetch, authedGet } from "../lib/actionFetch.js";
import { SortButton } from "../lib/tableSort.jsx";
import { recordViewLoad } from "../lib/loadTimings.js";
import { APP_VERSION, DECISIONS_FILTER_STORAGE_KEY, DECISIONS_LIMIT_OPTIONS, DECISIONS_LIMIT_STORAGE_KEY } from "../lib/constants.js";
import { ColumnMenu, useColumnDrag, useTableColumns } from "../lib/tableColumns.jsx";
import { formatRelativeTime, isIpAddress } from "../lib/format.js";
import { SavedSearchesMenu, useSavedSearches } from "../components/SavedSearches.jsx";
import { addRecentSearch } from "../lib/savedSearches.js";
import { saveBlob, todayStamp } from "../lib/download.js";
import { t } from "../i18n/index.js";

// CrowdSec reports the scope as "Ip"; show it as "IP". Other scopes (Range, Country, ...) stay as reported.
function formatScope(scope) {
  if (!scope) return "IP";
  return String(scope).toLowerCase() === "ip" ? "IP" : scope;
}

const DECISION_COLUMNS = [
  { key: "value", label: t("Value") },
  { key: "scope", label: t("Scope") },
  { key: "country", label: t("Country") },
  { key: "scenario", label: t("Scenario / blocklist") },
  { key: "origin", label: t("Origin") },
  { key: "duration", label: t("Duration / until") },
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

const BAN_DURATION_OPTIONS = [["15m", t("15 minutes")], ["1h", t("1 hour")], ["4h", t("4 hours")], ["24h", t("24 hours")], ["7d", t("7 days")]];

// Manual ban: IP, duration and reason, then a confirmation. The server refuses protected addresses.
function BanIpForm({ demo, onDone }) {
  const [suggestions, setSuggestions] = useState([]);
  useEffect(() => {
    let active = true;
    fetch("/api/network-suggestions").then((response) => (response.ok ? response.json() : { suggestions: [] })).then((payload) => { if (active) setSuggestions(payload.suggestions || []); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const [ip, setIp] = useState("");
  const [duration, setDuration] = useState("24h");
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const ownDevices = useOwnDevices();
  // One of the own devices is (or lies in) what is being banned: warn first, then "Ban anyway".
  const ownDevice = ip.trim() ? findOwnDevice(ip.trim(), ownDevices) : null;

  const submit = async () => {
    setBusy(true);
    setResult(null);
    try {
      const response = await actionFetch("/api/actions/ban", { body: { ip: ip.trim(), duration, reason: reason.trim(), confirmOwnDevice: Boolean(ownDevice) } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setResult({ ok: true, text: t("{ip} banned for {duration}.", { ip: ip.trim(), duration: BAN_DURATION_OPTIONS.find(([value]) => value === duration)?.[1] || duration }) });
      setSuggestions((list) => list.filter((item) => item.network !== ip.trim()));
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
        <input value={ip} onChange={(event) => { setIp(event.target.value); setConfirming(false); }} placeholder={t("IP address or network to ban, e.g. 203.0.113.7 or 203.0.113.0/24")} aria-label={t("IP address or network to ban")} spellCheck="false" />
        <select value={duration} onChange={(event) => setDuration(event.target.value)} aria-label={t("Ban duration")}>
          {BAN_DURATION_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <input value={reason} maxLength={120} onChange={(event) => setReason(event.target.value)} placeholder={t("Reason (optional)")} aria-label={t("Ban reason")} />
        {!confirming && <button type="submit" disabled={busy || !ip.trim()}>{t("Ban IP")}</button>}
        {confirming && (
          <span className="whitelistConfirm">{ownDevice && <strong className="ownDeviceWarning" role="alert">{t("Warning: {name} is one of your own devices. You may lock yourself out.", { name: ownDeviceName(ownDevice) })} </strong>}{ip.includes("/") ? t("Ban the whole network {ip} for {duration}? Every address in it is blocked.", { ip: ip.trim(), duration: BAN_DURATION_OPTIONS.find(([value]) => value === duration)?.[1] }) : t("Ban {ip} for {duration}?", { ip: ip.trim(), duration: BAN_DURATION_OPTIONS.find(([value]) => value === duration)?.[1] })}
            <button type="button" disabled={busy} onClick={() => setConfirming(false)}>{t("Cancel")}</button>
            <button type="button" className="danger" disabled={busy} onClick={submit}>{busy ? t("Banning…") : ownDevice ? t("Ban anyway") : t("Confirm")}</button>
          </span>
        )}
      </form>
      {suggestions.length > 0 && (
        <div className="networkSuggestions" role="group" aria-label={t("Suggested networks")}>
          <span>{t("Several attackers from the same network:")}</span>
          {suggestions.map((item) => (
            <button type="button" key={item.network} title={t("{count} banned addresses, e.g. {examples}", { count: item.ips, examples: item.examples.join(", ") })} onClick={() => { setIp(item.network); setConfirming(false); setResult(null); if (!reason && item.scenario) setReason(item.scenario); }}>
              {item.network} <em>{t("{count} IPs", { count: item.ips })}</em>
            </button>
          ))}
        </div>
      )}
      {demo && <p className="whitelistDescription" role="note">{t("Demo: banning is only simulated, nothing is sent to CrowdSec.")}</p>}
      {result && <p className={`eventActionResult ${result.ok ? "ok" : "error"}`} role="status">{result.text}</p>}
    </div>
  );
}

export function DecisionsView({ onSelectIp, refreshSeconds, refreshSignal, canBan = false, demoMode = false }) {
  // Lifting the ban of a whole network: asks first, then removes exactly that range.
  const [lift, setLift] = useState(null);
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
  const refreshingTimer = useRef(0);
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

  const loadDecisions = useCallback(async (refresh = false, quiet = false) => {
    if (!quiet) setLoading(true);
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
      // The list at hand is shown at once while the server loads a new one: ask again until it is in.
      window.clearTimeout(refreshingTimer.current);
      if (payload.refreshing) refreshingTimer.current = window.setTimeout(() => loadDecisions(false, true), 2000);
      recordViewLoad("decisions", `/api/decisions?${params}`, APP_VERSION);
      // Sync the offset from the server response; the page size stays as chosen by hand.
      setOffset(payload.offset ?? 0);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [appliedQuery, direction, limit, offset, originFilter, sort]);

  useEffect(() => () => window.clearTimeout(refreshingTimer.current), []);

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
      const response = await authedGet(`/api/export/decisions?${params}`, { headers: demoHeaders() });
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

  const confirmLift = async (value) => {
    setLift((current) => ({ ...current, busy: true, error: "" }));
    try {
      const response = await actionFetch("/api/actions/delete-network", { body: { ip: value } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setLift(null);
      loadDecisions(true);
    } catch (error) {
      setLift({ value, busy: false, error: error.message });
    }
  };

  // Button (and confirmation) to lift the ban of a whole network; only on range rows.
  const liftControl = (item) => {
    const value = item.ip || item.value;
    if (!canBan || String(item.scope || "").toLowerCase() !== "range" || !value) return null;
    if (lift?.value !== value) return <button type="button" className="networkLift" onClick={(event) => { event.stopPropagation(); setLift({ value, busy: false, error: "" }); }}>{t("Lift ban")}</button>;
    return (
      <span className="networkLiftConfirm" onClick={(event) => event.stopPropagation()}>
        {t("Lift the ban of {ip}?", { ip: value })}
        <button type="button" disabled={lift.busy} onClick={() => setLift(null)}>{t("Cancel")}</button>
        <button type="button" className="danger" disabled={lift.busy} onClick={() => confirmLift(value)}>{lift.busy ? t("Working…") : t("Confirm")}</button>
        {lift.error && <small className="homeError">{lift.error}</small>}
      </span>
    );
  };

  // Cells of a flat decision row.
  const flatCell = (key, item) => {
    switch (key) {
      case "value": return <td><strong>{item.ip || item.value || t("unknown")}</strong><OwnDeviceChip ip={item.ip || item.value} />{liftControl(item)}</td>;
      case "scope": return <td>{formatScope(item.scope)}</td>;
      case "country": return <td>{item.country || "??"}</td>;
      case "scenario": return <td title={item.scenario}><ScenarioLink value={item.scenario} /></td>;
      case "origin": return <td>{item.origin === "honeypot" ? <span className="originChip honeypot">{t("honeypot")}</span> : item.origin || t("unknown")}</td>;
      default: return <td title={item.until}>{item.duration || item.until || t("active")}</td>;
    }
  };

  // Cells of an IP group row (one IP, one or more decisions).
  const groupCell = (key, item, { multiple, open, single, matchedCount }) => {
    switch (key) {
      case "value": return (
        <td>
          <strong>{item.ip || item.value || t("unknown")}</strong>
          <OwnDeviceChip ip={item.ip || item.value} />
          {liftControl(item)}
          {multiple && (
            <button type="button" className="decisionExpand" aria-expanded={open} aria-label={open ? t("Collapse {count} scenarios of {ip}", { count: item.scenarioCount, ip: item.ip || item.value }) : t("Expand {count} scenarios of {ip}", { count: item.scenarioCount, ip: item.ip || item.value })} onClick={(event) => { event.stopPropagation(); setExpanded((value) => ({ ...value, [item.key]: !open })); }}>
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
          {!open && matchedCount < item.decisions.length ? ` · ${t("{matchedCount} matching", { matchedCount })}` : ""}
        </td>
      ) : <td title={single.scenario}><ScenarioLink value={single.scenario} /></td>;
      case "origin": return <td title={item.origins.join(", ")}>{item.origins.map((origin, index) => <Fragment key={origin}>{index > 0 && ", "}{origin === "honeypot" ? <span className="originChip honeypot">{t("honeypot")}</span> : origin}</Fragment>)}</td>;
      default: return <td title={multiple ? t("Longest duration of this address") : single.until}>{multiple ? item.longestDuration || t("active") : single.duration || single.until || t("active")}</td>;
    }
  };

  // Cells of an expanded child row; only scenario, origin and duration carry data.
  const childCell = (key, entry) => {
    switch (key) {
      case "scenario": return <td title={entry.scenario}><ScenarioLink value={entry.scenario} /></td>;
      case "origin": return <td>{entry.origin || t("unknown")}</td>;
      case "duration": return <td title={entry.until}>{entry.duration || entry.until || t("active")}</td>;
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
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search, e.g. origin=capi or scenario=/http-.*/i")} title={t("Field filters: value, scope, country, scenario, origin, duration, until. Regex: /pattern/i")} />
          <button type="submit">{t("Search")}</button>
        </form>
        <div className={`decisionsTools${canBan ? " withBan" : ""}`}>
          <SavedSearchesMenu state={searches} update={updateSearches} current={{ query: appliedQuery, origin: originFilter }} onApply={applySavedSearch} />
          <button type="button" className="exportToggle" title={t("Download all decisions of the current search as a JSON file")} onClick={exportDecisions} disabled={!decisions}><Download size={16} /> {t("Export")}</button>
          {canBan && <button type="button" className="banIpToggle" aria-expanded={banOpen} onClick={() => setBanOpen((value) => !value)}><ShieldBan size={16} /> {t("Ban IP")}</button>}
        </div>
      </div>
      {exportError && <div className="warning">{t("export: {error}", { error: exportError })}</div>}
      {canBan && banOpen && <BanIpForm demo={demoMode} onDone={() => loadDecisions(true)} />}
      </div>

      <div className="decisionsSummary">
        <Metric icon={<ShieldAlert />} label={t("All Decisions")} value={decisions?.total || 0} />
        <Metric icon={<Search />} label={t("Matching")} value={decisions?.matched || 0} />
        <Metric icon={<Globe2 />} label={t("Countries")} value={decisions?.countries || 0} />
        <Metric icon={<Crosshair />} label={t("Scenarios")} value={decisions?.scenarios || 0} />
      </div>

      <DecisionBlockedIpSummary total={decisions?.uniqueBlockedIps || 0} origins={decisions?.blockedIpsByOrigin || []} activeOrigin={originFilter} onToggle={toggleOrigin} />

      <div className="decisionRankingStrip">
        <DecisionRanks title={t("Top scenarios")} items={decisions?.topScenarios || []} />
        <DecisionRanks title={t("Top countries")} items={decisions?.topCountries || []} />
        <DecisionRanks title={t("Top origins")} items={decisions?.topOrigins || []} />
      </div>

      <div className="decisionsTableWrap">
        {error && <div className="warning">{t("decisions: {error}", { error })}</div>}
        {!error && loading && !decisions && <div className="modalLoading">{t("Loading CrowdSec enforcement decisions...")}</div>}
        {!error && decisions && (
          <>
          <div className="columnMenuBar"><ColumnMenu columns={DECISION_COLUMNS} state={layout} /></div>
          <table className="decisionsTable">
            <thead><tr>{layout.visible.map((column) => (
              <th key={column.key} {...headerProps(column.key)}>{sortHeader(column.key, column.label)}{column.key === "value" && groups.length > 0 && (
                <button type="button" className="decisionExpand decisionExpandAll" aria-label={allOpen ? t("Collapse all addresses") : t("Expand all addresses")} title={allOpen ? t("Collapse all") : t("Expand all")} onClick={toggleAll}>
                  {allOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
              )}</th>
            ))}</tr></thead>
            <tbody>
              {decisions.items.map((item) => {
                if (!item.decisions) {
                  return (
                    <tr className={isIpAddress(item.ip) ? "clickableRow" : ""} key={item.id ?? item.ip} onClick={() => isIpAddress(item.ip) && onSelectIp(item.ip, item)}>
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
                  <tr className={`decisionGroupRow${isIpAddress(item.ip) ? " clickableRow" : ""}`} key={item.key} onClick={() => isIpAddress(item.ip) && onSelectIp(item.ip, item)}>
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
          <span>{t("IPs per page")}</span>
          <select value={limit} onChange={handleLimitChange} disabled={loading} aria-label={t("IPs per page")}>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={200}>200</option>
          </select>
        </label>
        <span>{decisions?.refreshing ? t("Cached {time}, updating…", { time: formatRelativeTime(decisions?.cachedAt) }) : t("Cached {time}", { time: formatRelativeTime(decisions?.cachedAt) })}</span>
        <div>
          <button type="button" disabled={offset === 0 || loading} onClick={() => setOffset((value) => Math.max(0, value - limit))}>{t("Previous")}</button>
          <strong>{decisions?.offset !== undefined ? decisions.offset + 1 : offset + 1}–{Math.min((decisions?.offset ?? offset) + limit, decisions?.groupCount || 0)} {t("of {total}", { total: decisions?.groupCount || 0 })}</strong>
          <button type="button" disabled={decisions?.nextOffset == null || loading} onClick={() => setOffset(decisions.nextOffset)}>{t("Next")}</button>
        </div>
      </footer>
    </section>
  );
}

function DecisionBlockedIpSummary({ total, origins, activeOrigin, onToggle }) {
  return (
    <section className="decisionBlockedIpSummary" aria-label={t("Blocked IP address summary")}>
      <Metric icon={<ShieldAlert />} label={t("Blocked IP addresses")} value={total} />
      <div className="decisionBlockedIpOrigins" aria-label={t("Blocked IP addresses by decision origin")}>
        {origins.map((origin) => (
          <button type="button" className={`decisionOrigin decisionOrigin--${origin.key}${activeOrigin === origin.key ? " active" : ""}`} key={origin.key} aria-pressed={activeOrigin === origin.key} title={activeOrigin === origin.key ? t("Click to clear the origin filter") : t("Show only {label} decisions", { label: origin.label })} onClick={() => onToggle(origin.key)}>
            <span>{origin.label}</span><strong>{origin.count}</strong>
          </button>
        ))}
        {!origins.length && <span className="decisionOriginEmpty">{t("No IP decisions")}</span>}
      </div>
    </section>
  );
}

function DecisionRanks({ title, items }) {
  return (
    <div><strong>{title}</strong><span>{items.slice(0, 5).map((item) => `${item.label} ${item.count}`).join(" · ") || t("No data")}</span></div>
  );
}
