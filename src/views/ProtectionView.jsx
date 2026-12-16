import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, BarChart3, Globe2, ShieldAlert, ShieldCheck, Timer, X } from "lucide-react";
import { Metric } from "../components/Metrics.jsx";
import { SortableHeader, sortTableItems, useTableSort } from "../lib/tableSort.jsx";
import { formatTime } from "../lib/format.js";

const PROTECTION_SORT_STORAGE_KEY = "crowdsec-map.protectionSort";

const PROTECTION_SORT_COLUMNS = [
  { key: "hostname", label: "Hostname", type: "text", value: (item) => item.hostname },
  { key: "processedRequests", label: "Requests", type: "number", value: (item) => item.processedRequests },
  { key: "httpBlockedRequests", label: "Blocked", type: "number", value: (item) => item.httpBlockedRequests },
  { key: "blockRate", label: "Rate", type: "number", value: (item) => item.blockRate },
];

export function ProtectionView({ refreshSignal, onSelectIp, hideInternal }) {
  const [days, setDays] = useState(1);
  const [ipDrilldown, setIpDrilldown] = useState(null);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadProtection = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/protection?days=${days}${hideInternal ? "&hideInternal=1" : ""}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setSummary(payload);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [days, hideInternal]);

  useEffect(() => { loadProtection(); }, [loadProtection]);

  useEffect(() => {
    if (refreshSignal > 0) loadProtection();
  }, [loadProtection, refreshSignal]);

  const [hostSort, toggleHostSort] = useTableSort(PROTECTION_SORT_STORAGE_KEY, PROTECTION_SORT_COLUMNS);
  const sortedHosts = useMemo(() => sortTableItems(summary?.hosts || [], hostSort, PROTECTION_SORT_COLUMNS), [summary, hostSort]);
  const hostSortColumn = PROTECTION_SORT_COLUMNS.find((column) => column.key === hostSort?.key);

  const maxRequests = Math.max(1, ...(summary?.timeline || []).map((item) => item.processedRequests));
  return (
    <section className="protectionView">
      <div className="protectionControls">
        <div className="segmented" role="group" aria-label="Protection time range">
          {[1, 3, 7].map((value) => <button type="button" className={days === value ? "active" : ""} key={value} onClick={() => setDays(value)}>{value === 1 ? "24h" : `${value}d`}</button>)}
        </div>
      </div>

      <div className="protectionSummary">
        <Metric icon={<Activity />} label="Processed Requests" value={summary?.totals?.processedRequests || 0} />
        <Metric icon={<ShieldAlert />} label="HTTP Blocked" value={summary?.totals?.httpBlockedRequests || 0} />
        <Metric icon={<ShieldCheck />} label="Block Rate" value={`${summary?.totals?.blockRate || 0}%`} />
        <Metric icon={<Globe2 />} label="Active Hostnames" value={summary?.totals?.activeHostnames || 0} />
      </div>

      {error && <div className="warning">protection: {error}</div>}
      {!error && loading && !summary && <div className="modalLoading">Reading proxy access logs...</div>}
      {summary?.warning && <div className="warning">{summary.warning}</div>}
      {summary?.timedOut && <div className="warning">Log scan stopped at the configured investigation timeout; increase INVESTIGATION_TIMEOUT_MS for a complete result.</div>}

      <div className="protectionGrid">
        <section className="protectionTrend">
          <header><div><h3>Request activity</h3><p>{summary?.parsedRequests || 0} parsed access-log entries · {summary?.availableFiles || 0} readable source{summary?.availableFiles === 1 ? "" : "s"}</p></div><span>403 / 429 / 444 are counted as HTTP-blocked</span></header>
          <div className="protectionBars" aria-label="Processed request volume by hour">
            {(summary?.timeline || []).map((item) => <div className="protectionBucket" key={item.timestamp} title={`${formatTime(item.timestamp)} · ${item.processedRequests} requests · ${item.httpBlockedRequests} blocked`}><i style={{ height: `${Math.max(4, (item.processedRequests / maxRequests) * 100)}%` }} />{item.httpBlockedRequests > 0 && <b style={{ height: `${Math.max(4, (item.httpBlockedRequests / maxRequests) * 100)}%` }} />}</div>)}
            {!summary?.timeline?.length && <p className="protectionEmpty">No timestamped access-log entries in this period.</p>}
          </div>
          <footer><span>Teal: processed requests</span><span>Amber: HTTP 403 / 429 / 444</span></footer>
        </section>

        <section className="protectionHosts">
          <header><div><h3>Top protected hostnames</h3><p>{hostSortColumn ? `Sorted by ${hostSortColumn.label.toLowerCase()} (${hostSort.direction === "asc" ? "ascending" : "descending"})` : "Sorted by HTTP-blocked requests"}</p></div></header>
          <div className="protectionTableWrap"><table><thead><tr>{PROTECTION_SORT_COLUMNS.map((column) => <SortableHeader key={column.key} column={column} sort={hostSort} onSort={toggleHostSort} />)}</tr></thead><tbody>
            {sortedHosts.map((item) => <tr key={item.hostname}><td><strong>{item.hostname}</strong></td><td>{item.processedRequests ? <button type="button" className="protectionCount" onClick={() => setIpDrilldown({ hostname: item.hostname, kind: "all" })} title={`Show client IPs of all requests for ${item.hostname}`}>{item.processedRequests}</button> : 0}</td><td>{item.httpBlockedRequests ? <button type="button" className="protectionCount hot" onClick={() => setIpDrilldown({ hostname: item.hostname, kind: "blocked" })} title={`Show client IPs of blocked requests for ${item.hostname}`}>{item.httpBlockedRequests}</button> : 0}</td><td><span className={item.httpBlockedRequests ? "blockRate hot" : "blockRate"}>{item.blockRate}%</span></td></tr>)}
            {summary && !summary.hosts?.length && <tr><td colSpan="4" className="protectionEmpty">No supported access-log entries found.</td></tr>}
          </tbody></table></div>
        </section>
      </div>
      {ipDrilldown && <ProtectionIpModal hideInternal={hideInternal} hostname={ipDrilldown.hostname} kind={ipDrilldown.kind} days={days} onClose={() => setIpDrilldown(null)} onSelectIp={onSelectIp} />}
    </section>
  );
}

function ProtectionIpModal({ hostname, kind, days, hideInternal, onClose, onSelectIp }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const blocked = kind === "blocked";
  const windowLabel = days === 1 ? "24h" : `${days}d`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    fetch(`/api/protection/ips?${new URLSearchParams({ hostname, days: String(days), kind, ...(hideInternal ? { hideInternal: "1" } : {}) })}`)
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
        if (!cancelled) setDetail(payload);
      })
      .catch((loadError) => { if (!cancelled) setError(loadError.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [hostname, kind, days, hideInternal]);

  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const countOf = (item) => (blocked ? item.blockedRequests : item.requests);
  const maxCount = Math.max(1, ...(detail?.items || []).map(countOf));
  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="ipModal groupModal" role="dialog" aria-modal="true" aria-labelledby="protection-ip-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div>
            <h3 id="protection-ip-title">{hostname}</h3>
            <p>{blocked ? "Client IPs of blocked requests (403 / 429 / 444)" : "Client IPs of all requests"} · {windowLabel} window · select an IP for details</p>
          </div>
          <button type="button" onClick={onClose} title="Close" aria-label="Close"><X size={18} /></button>
        </header>
        {error && <div className="warning">{error}</div>}
        {loading && <div className="modalLoading">Loading client IPs...</div>}
        {!loading && detail && (
          <>
            <div className="ipSummaryGrid">
              <Metric icon={<BarChart3 />} label="Unique IPs" value={detail.uniqueIps || 0} />
              <Metric icon={<Activity />} label={blocked ? "Blocked Requests" : "Requests"} value={detail.items.reduce((sum, item) => sum + countOf(item), 0)} />
              <Metric icon={<Timer />} label="Window" value={windowLabel} />
            </div>
            <div className="groupIpList">
              {detail.items.length === 0 ? (
                <p>No client IPs recorded for this hostname in the selected window.</p>
              ) : detail.items.map((item) => (
                <button type="button" className="groupIpRow" key={item.ip} onClick={() => onSelectIp?.(item.ip)}>
                  <span><strong>{item.ip}</strong><i style={{ width: `${Math.max(4, (countOf(item) / maxCount) * 100)}%` }} /></span>
                  <em>{blocked ? `${item.blockedRequests} blocked` : `${item.requests} requests`}</em>
                  <small>{blocked ? `${item.requests} total` : `${item.blockedRequests} blocked`}</small>
                  <small>{formatTime(item.lastSeen)}</small>
                </button>
              ))}
            </div>
            {detail.uniqueIps > detail.items.length && <p className="protectionEmpty">Showing top {detail.items.length} of {detail.uniqueIps} IPs.</p>}
          </>
        )}
      </section>
    </div>
  );
}
