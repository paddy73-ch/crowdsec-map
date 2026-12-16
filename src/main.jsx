import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Activity, AlertTriangle, ArrowUpCircle, ArrowUpRight, BarChart3, Check, ChevronDown, ChevronUp, Copy, Crosshair, Filter, Globe2, Map as MapIcon, Maximize2, Moon, RefreshCcw, Search, Settings, ShieldAlert, ShieldCheck, Sun, Timer, UserRoundSearch, X } from "lucide-react";
import { geoEqualEarth, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import world from "world-atlas/countries-110m.json";
import { isInternalIp } from "../server/internalIp.js";
import packageInfo from "../package.json";
import changelogText from "../CHANGELOG.md?raw";
import "./styles.css";

const countries = feature(world, world.objects.countries).features;
// __APP_COMMIT__ is injected at build time (short git SHA, empty for local builds).
const APP_VERSION = __APP_COMMIT__ ? `v${packageInfo.version} · ${__APP_COMMIT__}` : `v${packageInfo.version}`;
const DEFAULT_HOME = { latitude: 47.4426, longitude: 9.5329 };
const SOURCE_OPTIONS = [
  ["auto", "Auto"],
  ["lapi-alerts", "LAPI alerts · detections"],
  ["cscli", "cscli · fallback"],
  ["sample", "Sample"]
];
const REFRESH_OPTIONS = [
  [30, "30s"],
  [60, "1min"],
  [300, "5min"],
  [1800, "30min"]
];
const REFRESH_STORAGE_KEY = "crowdsec-map-refresh-seconds";
const MAX_MAP_POINTS = 180;
const MAX_SIGNAL_PATHS = 30;
const MAX_TIMELINE_COLUMNS = 9;
const MAX_TIMELINE_ROWS = 3;
const METRIC_PAGE_SIZE = 50;
const TIMELINE_MIN_CARD_WIDTH = 132;
const TIMELINE_GAP = 10;
const RANK_MODES = [
  ["countries", "Countries"],
  ["ips", "IPs"],
  ["scenarios", "Scenarios"],
  ["bans", "Bans"]
];
const EMPTY_RANK_ITEMS = [];
const RANK_MODE_STORAGE_PREFIX = "crowdsec-map-rank-mode";
const TIMELINE_ROWS_STORAGE_KEY = "crowdsec-map-timeline-rows";
const THEME_STORAGE_KEY = "crowdsec-map-theme";
const HOME_STORAGE_KEY = "crowdsec-map-home-location";
const HIDE_INTERNAL_STORAGE_KEY = "crowdsec-map-hide-internal-ips";
const HISTORY_DAYS_OPTIONS = [7, 30, 90];
const HISTORY_GROUP_OPTIONS = [
  ["cidr24", "CIDR /24"],
  ["asn", "ASN"],
  ["ip", "IP"],
  ["scenario", "Scenario"],
  ["country", "Country"]
];

function App() {
  const [source, setSource] = useState("auto");
  const [refreshSeconds, setRefreshSeconds] = useState(readStoredRefreshSeconds);
  const [theme, setTheme] = useState(readStoredTheme);
  const [view, setView] = useState("live");
  const [hiddenMenuOpen, setHiddenMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [updateStatus, setUpdateStatus] = useState(null);
  const [updateChecking, setUpdateChecking] = useState(false);

  // Manual check: the server skips its 6 h cache and asks GitHub again.
  const checkForUpdate = useCallback(async () => {
    setUpdateChecking(true);
    try {
      const response = await fetch("/api/system/update-status?refresh=1");
      if (response.ok) setUpdateStatus(await response.json());
    } catch {
      // keep the previous status
    } finally {
      setUpdateChecking(false);
    }
  }, []);

  useEffect(() => {
    fetch("/api/system/update-status")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        setUpdateStatus(payload);
        // The Gotify message links to /#update: open the changelog with the Update now button.
        if (payload?.state === "update_available" && window.location.hash === "#update") {
          setChangelogOpen(true);
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
        }
      })
      .catch(() => {});
  }, []);
  const [hideInternal, setHideInternal] = useState(readStoredHideInternal);
  const [homeOverride, setHomeOverride] = useState(readStoredHome);
  const [rawData, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [metricMode, setMetricMode] = useState("");
  const [selectedIp, setSelectedIp] = useState("");
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [eventDrilldown, setEventDrilldown] = useState(null);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [viewRefreshSignals, setViewRefreshSignals] = useState({ protection: 0, decisions: 0, whitelists: 0 });
  const [selectedMapGroup, setSelectedMapGroup] = useState(null);
  const [filters, setFilters] = useState({ query: "", country: "all", scenario: "all", age: "all" });
  const requestControllerRef = useRef(null);

  const loadData = useCallback(async () => {
    requestControllerRef.current?.abort();
    const controller = new AbortController();
    requestControllerRef.current = controller;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/attacks?source=${encodeURIComponent(source)}`, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      setData(await response.json());
    } catch (loadError) {
      if (loadError.name === "AbortError") return;
      setError(loadError.message);
    } finally {
      if (requestControllerRef.current === controller) setLoading(false);
    }
  }, [source]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    window.localStorage.setItem(REFRESH_STORAGE_KEY, String(refreshSeconds));
  }, [refreshSeconds]);

  useEffect(() => {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    try {
      if (homeOverride) window.localStorage.setItem(HOME_STORAGE_KEY, JSON.stringify(homeOverride));
      else window.localStorage.removeItem(HOME_STORAGE_KEY);
    } catch { /* storage unavailable */ }
  }, [homeOverride]);

  useEffect(() => {
    try { window.localStorage.setItem(HIDE_INTERNAL_STORAGE_KEY, hideInternal ? "1" : "0"); } catch { /* storage unavailable */ }
  }, [hideInternal]);

  useEffect(() => {
    const interval = window.setInterval(loadData, refreshSeconds * 1000);
    return () => window.clearInterval(interval);
  }, [refreshSeconds, loadData]);

  const data = useMemo(() => (hideInternal ? withoutInternalAlerts(rawData) : rawData), [rawData, hideInternal]);
  const attacks = data?.alerts || EMPTY_RANK_ITEMS;
  const totals = data?.totals || {};
  const filterOptions = useMemo(() => buildFilterOptions(attacks), [attacks]);
  const filteredAttacks = useMemo(() => filterAttacks(attacks, filters), [attacks, filters]);

  useEffect(() => {
    if (selectedEvent && !filteredAttacks.includes(selectedEvent)) setSelectedEvent(null);
  }, [filteredAttacks, selectedEvent]);

  const refreshCurrentView = useCallback(() => {
    if (view === "protection" || view === "decisions" || view === "whitelists") {
      setViewRefreshSignals((current) => ({ ...current, [view]: current[view] + 1 }));
      return;
    }
    loadData();
  }, [loadData, view]);

  return (
    <main className={`appShell theme${theme === "light" ? "Light" : "Dark"}`}>
      <Sidebar data={data} totals={totals} attacks={filteredAttacks} onOpenMetric={setMetricMode} onOpenSettings={() => setSettingsOpen(true)} onOpenChangelog={() => setChangelogOpen(true)} updateStatus={updateStatus} updateChecking={updateChecking} onCheckUpdate={checkForUpdate} />
      <section className={`mapStage mapStage--${view}`}>
        <Toolbar
          view={view}
          setView={setView}
          theme={theme}
          setTheme={setTheme}
          source={source}
          setSource={setSource}
          refreshSeconds={refreshSeconds}
          setRefreshSeconds={setRefreshSeconds}
          data={data}
          loading={loading}
          onRefresh={refreshCurrentView}
          onOpenHiddenMenu={() => setHiddenMenuOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          updateStatus={updateStatus}
          updateChecking={updateChecking}
          onCheckUpdate={checkForUpdate}
          onOpenChangelog={() => setChangelogOpen(true)}
        />
        {view === "live" ? (
          <>
            <DataSourceBanner error={error} sourceError={data?.sourceError} sampleFallback={data?.sampleFallback} warning={data?.warning} source={data?.source} />
            <LiveFilterBar filters={filters} setFilters={setFilters} options={filterOptions} resultCount={filteredAttacks.length} totalCount={attacks.length} />
            <div className="liveMapStack">
              <WorldMap attacks={filteredAttacks} home={homeOverride || data?.home} initialLoading={loading && !data} onExpand={() => { setSelectedMapGroup(null); setMapExpanded(true); }} />
              <ActivityTrend attacks={filteredAttacks} onSelectBucket={(bucket) => setEventDrilldown({ title: `Attack activity · ${bucket.label}`, subtitle: `${bucket.count} attempts in this time segment`, attacks: bucket.attacks })} />
              <AgeLegend />
            </div>
            <EventTable attacks={filteredAttacks} activeBans={data?.activeBans || []} bansKnown={activeBansKnown(data)} endedBans={data?.endedBans} selectedEvent={selectedEvent} onSelectEvent={setSelectedEvent} />
            {selectedEvent && <EventDetailDrawer event={selectedEvent} activeBans={data?.activeBans || []} bansKnown={activeBansKnown(data)} endedBans={data?.endedBans} actions={data?.actionsEnabled ? { allowlist: Boolean(data.allowlistEnabled), onDone: loadData } : null} onClose={() => setSelectedEvent(null)} onInvestigate={(ip) => { setSelectedEvent(null); setSelectedIp(ip); }} />}
            {eventDrilldown && <EventCollectionDrawer detail={eventDrilldown} activeBans={data?.activeBans || []} onClose={() => setEventDrilldown(null)} onInvestigate={(ip) => { setEventDrilldown(null); setSelectedIp(ip); }} />}
            {mapExpanded && <ExpandedMapModal attacks={filteredAttacks} home={homeOverride || data?.home} error={error || data?.warning} selectedGroup={selectedMapGroup} onSelectGroup={setSelectedMapGroup} onClose={() => { setMapExpanded(false); setSelectedMapGroup(null); }} onInspect={(detail) => { setMapExpanded(false); setSelectedMapGroup(null); setEventDrilldown(detail); }} onInvestigate={(ip) => { setMapExpanded(false); setSelectedMapGroup(null); setSelectedIp(ip); }} />}
          </>
        ) : view === "history" ? (
          <HistoryView />
        ) : view === "protection" ? (
          <ProtectionView refreshSignal={viewRefreshSignals.protection} onSelectIp={setSelectedIp} hideInternal={hideInternal} />
        ) : view === "whitelists" ? (
          <WhitelistsView onSelectIp={setSelectedIp} refreshSeconds={refreshSeconds} refreshSignal={viewRefreshSignals.whitelists} />
        ) : (
          <DecisionsView onSelectIp={setSelectedIp} refreshSeconds={refreshSeconds} refreshSignal={viewRefreshSignals.decisions} />
        )}
        {settingsOpen && <SettingsModal updateStatus={updateStatus} updateChecking={updateChecking} onCheckUpdate={checkForUpdate} onOpenChangelog={() => { setSettingsOpen(false); setChangelogOpen(true); }} hideInternal={hideInternal} setHideInternal={setHideInternal} home={homeOverride || data?.home || DEFAULT_HOME} homeIsCustom={Boolean(homeOverride)} onHomeChange={setHomeOverride} onClose={() => setSettingsOpen(false)} />}
        {changelogOpen && <ChangelogModal updateStatus={updateStatus} onClose={() => setChangelogOpen(false)} />}
        {hiddenMenuOpen && <HiddenMenuModal onClose={() => setHiddenMenuOpen(false)} />}
      </section>
      {metricMode && (
        <MetricDrilldownModal
          data={data}
          initialMode={metricMode}
          onClose={() => setMetricMode("")}
          onSelectIp={(ip) => {
            setMetricMode("");
            setSelectedIp(ip);
          }}
        />
      )}
      {selectedIp && <IpDetailModal ip={selectedIp} days={7} onClose={() => setSelectedIp("")} />}
    </main>
  );
}

function Sidebar({ data, totals, attacks, onOpenMetric, onOpenSettings, onOpenChangelog, updateStatus, updateChecking, onCheckUpdate }) {
  const rankings = useMemo(() => buildRankings(data?.alerts || [], data?.activeBans || []), [data?.alerts, data?.activeBans]);
  const uniqueAttackers = useMemo(() => new Set((data?.alerts || []).map((item) => item.ip).filter(Boolean)).size, [data?.alerts]);
  const anomaly = useMemo(() => buildAnomaly(attacks), [attacks]);

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brandMark"><ShieldAlert size={22} /></span>
        <div>
          <h1>CrowdSec Map</h1>
          <p>Live attacks <button type="button" className="versionLink" onClick={onOpenChangelog} title="Show changelog">{APP_VERSION}</button>{updateStatus?.state === "update_available" && <a className="updateBadge" href={updateStatus.releaseUrl} target="_blank" rel="noreferrer" title={`Update available: v${updateStatus.latestVersion}`} aria-label={`Update available: v${updateStatus.latestVersion}`}><ArrowUpCircle size={14} /></a>}</p>
        </div>
        <UpdateCheckButton className="sidebarUpdateCheck" updateStatus={updateStatus} checking={updateChecking} onCheck={onCheckUpdate} size={16} />
        <button type="button" className="sidebarSettings" onClick={onOpenSettings} title="Settings" aria-label="Settings"><Settings size={16} /></button>
      </div>

      <div className="metricGrid">
        <Metric icon={<Activity />} label="Current Alerts" value={totals.alerts || 0} onClick={() => onOpenMetric("alerts")} />
        <Metric icon={<UserRoundSearch />} label="Unique Attackers" value={uniqueAttackers} onClick={() => onOpenMetric("alerts")} />
        <Metric icon={<Globe2 />} label="Countries" value={totals.countries || 0} onClick={() => onOpenMetric("countries")} />
        <Metric icon={<ShieldAlert />} label="Active Bans" value={totals.activeBans || 0} onClick={() => onOpenMetric("bans")} />
      </div>

      <Panel rankings={rankings} initialMode="countries" storageKey="top" />
      <Panel rankings={rankings} initialMode="ips" storageKey="bottom" wide />

      <div className="anomalyCard">
        <AlertTriangle size={17} />
        <div><strong>{anomaly ? "Activity concentration" : "No anomaly detected"}</strong><p>{anomaly || "Attack distribution is currently stable."}</p></div>
      </div>

    </aside>
  );
}

function LiveFilterBar({ filters, setFilters, options, resultCount, totalCount }) {
  const update = (field, value) => setFilters((current) => ({ ...current, [field]: value }));
  const activeCount = Object.values(filters).filter((value) => value && value !== "all").length;
  return (
    <section className="liveFilterBar" aria-label="Live attack filters">
      <label className="filterSearch"><Search size={16} /><input value={filters.query} onChange={(event) => update("query", event.target.value)} placeholder="Search IP, ASN, country or scenario" /></label>
      <label><span>Scenario</span><select value={filters.scenario} onChange={(event) => update("scenario", event.target.value)}><option value="all">All scenarios</option>{options.scenarios.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label><span>Country</span><select value={filters.country} onChange={(event) => update("country", event.target.value)}><option value="all">All countries</option>{options.countries.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label><span>Time range</span><select value={filters.age} onChange={(event) => update("age", event.target.value)}><option value="all">All current alerts</option><option value="15m">Last 15 minutes</option><option value="1h">Last hour</option><option value="24h">Last 24 hours</option></select></label>
      <div className="filterResult"><Filter size={15} /><strong>{resultCount}</strong><span>of {totalCount}</span></div>
      <button type="button" className="clearFilters" disabled={!activeCount} onClick={() => setFilters({ query: "", country: "all", scenario: "all", age: "all" })}>Clear {activeCount ? `(${activeCount})` : ""}</button>
    </section>
  );
}

function ActivityTrend({ attacks, onSelectBucket }) {
  const buckets = useMemo(() => buildTrendBuckets(attacks, 24), [attacks]);
  const max = Math.max(1, ...buckets.map((item) => item.count));
  return (
    <section className="activityTrend" aria-label="Attack activity over time">
      <header><div><h3>Attack activity</h3><p>Filtered event volume over the current alert window</p></div><strong>{attacks.reduce((sum, item) => sum + (Number(item.count) || 1), 0)} attempts</strong></header>
      <div className="trendBars">{buckets.map((item) => { const tooltip = `${item.dateLabel ? `${item.dateLabel} · ` : ""}${item.label} · ${item.count} attempts`; return <button type="button" className="trendBucket" key={item.key} data-tooltip={tooltip} aria-label={`${tooltip} · open details`} disabled={!item.attacks.length} onClick={() => onSelectBucket(item)}><i style={{ height: `${Math.max(5, (item.count / max) * 100)}%` }} /></button>; })}</div>
    </section>
  );
}

const EVENT_SORT_COLUMNS = [
  { key: "createdAt", label: "Time", type: "time", value: (item) => item.createdAt },
  { key: "ip", label: "Source IP", type: "ip", value: (item) => item.ip },
  { key: "country", label: "Country", type: "text", value: (item) => item.country },
  { key: "scenario", label: "Scenario", type: "text", value: (item) => readableScenario(item.scenario) },
  { key: "asn", label: "ASN / provider", type: "text", value: (item) => item.asn || item.asName },
  { key: "count", label: "Attempts", type: "number", value: (item) => item.count || 1 },
  { key: "status", label: "Status", type: "text", value: () => "" },
];

// Active bans are only a reliable reference when the server could read them.
// In demo mode or after a failed lookup the list is empty, so alerts must keep
// the status of their own decision instead of looking "deleted".
function activeBansKnown(data) {
  return Boolean(data) && !data.demoMode && !String(data.warning || "").includes("active-bans:");
}

// An alert keeps its original decision type forever. If the ban is no longer
// among the active bans, it was deleted (cscli decisions delete) or ran out.
function getEventStatus(item, banned, bansKnown, endedBans) {
  if (banned.has(item.ip)) return { key: "blocked", label: "Blocked" };
  if (item.decisionType !== "ban") return { key: "observed", label: "Observed" };
  if (!bansKnown) return { key: "blocked", label: "Blocked" };
  // The server watches the active bans: "deleted" = removed with this app, "expired" = ran out, otherwise removed some other way or before the app saw it.
  const ended = endedBans?.[item.ip];
  if (ended === "deleted") return { key: "deleted", label: "Deleted" };
  if (ended === "expired") return { key: "expired", label: "Expired" };
  return { key: "expired", label: "Ended" };
}

function EventTable({ attacks, activeBans, bansKnown, endedBans, selectedEvent, onSelectEvent }) {
  const banned = useMemo(() => new Set(activeBans.map((item) => item.ip || item.value).filter(Boolean)), [activeBans]);
  const [sort, toggleSort] = useTableSort(EVENT_SORT_STORAGE_KEY, EVENT_SORT_COLUMNS);
  const columns = useMemo(() => EVENT_SORT_COLUMNS.map((column) => column.key === "status"
    ? { ...column, value: (item) => getEventStatus(item, banned, bansKnown, endedBans).label }
    : column), [banned, bansKnown, endedBans]);
  const rows = useMemo(() => sortTableItems(attacks, sort, columns).slice(0, 12), [attacks, sort, columns]);
  return (
    <section className="eventTablePanel">
      <header><div><h3>Recent security events</h3><p>Click an event to investigate its source IP.</p></div><span>{attacks.length} matching</span></header>
      <div className="eventTableScroll"><table className="eventTable"><thead><tr>{EVENT_SORT_COLUMNS.map((column) => <SortableHeader key={column.key} column={column} sort={sort} onSort={toggleSort} />)}</tr></thead><tbody>
        {rows.map((item, index) => { const status = getEventStatus(item, banned, bansKnown, endedBans); const selected = selectedEvent === item; return <tr className={selected ? "selected" : ""} aria-selected={selected} key={`${item.id || item.ip}-${index}`} onClick={() => item.ip && onSelectEvent(item)} tabIndex={0} onKeyDown={(event) => event.key === "Enter" && item.ip && onSelectEvent(item)}><td>{formatTime(item.createdAt)}</td><td><strong>{item.ip || "unknown"}</strong></td><td>{item.country || "Unknown"}</td><td title={item.scenario}>{readableScenario(item.scenario)}</td><td>{item.asn || item.asName || "—"}</td><td>{item.count || 1}</td><td><span className={`eventStatus ${status.key}`}>{status.label}</span></td></tr>; })}
        {!rows.length && <tr><td colSpan="7" className="eventTableEmpty">No events match the current filters.</td></tr>}
      </tbody></table></div>
    </section>
  );
}

// Swipe-to-dismiss for side drawers: follows the pointer 1:1, projects the release
// velocity to decide between closing and springing back, and can be grabbed mid-flight.
function useDrawerGesture(onClose) {
  const ref = useRef(null);
  const closingRef = useRef(false);
  const dragRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const currentX = (node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).m41;
  const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const finishClose = useCallback(() => {
    if (closingRef.current) onCloseRef.current();
  }, []);

  const animateTo = useCallback((x, kind) => {
    const node = ref.current;
    if (!node) return;
    node.style.transition = kind === "exit"
      ? "transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 260ms linear"
      : "transform 520ms var(--spring-bounce)";
    node.style.transform = `translateX(${x}px)`;
    if (kind === "exit") node.style.opacity = "0";
  }, []);

  const requestClose = useCallback(() => {
    const node = ref.current;
    if (!node || closingRef.current) return;
    if (reducedMotion()) { onCloseRef.current(); return; }
    closingRef.current = true;
    node.style.animation = "none";
    animateTo(node.offsetWidth, "exit");
  }, [animateTo]);

  const onTransitionEnd = useCallback((event) => {
    if (event.target === ref.current && event.propertyName === "transform") finishClose();
  }, [finishClose]);

  const onPointerDown = useCallback((event) => {
    const node = ref.current;
    if (!node || event.button > 0 || event.target.closest("button, a, input, select, textarea")) return;
    // Grab the drawer wherever it currently is, even mid-animation (presentation value).
    const x = Math.max(0, currentX(node));
    node.style.animation = "none";
    node.style.transition = "none";
    node.style.transform = `translateX(${x}px)`;
    node.style.opacity = "";
    closingRef.current = false;
    dragRef.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY, origin: x, active: false, samples: [{ x: event.clientX, t: event.timeStamp }] };
  }, []);

  const onPointerMove = useCallback((event) => {
    const drag = dragRef.current;
    const node = ref.current;
    if (!drag || drag.id !== event.pointerId || !node) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.active) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dy) > Math.abs(dx)) { dragRef.current = null; return; }
      drag.active = true;
      node.setPointerCapture(event.pointerId);
    }
    drag.samples.push({ x: event.clientX, t: event.timeStamp });
    if (drag.samples.length > 6) drag.samples.shift();
    const next = drag.origin + dx;
    // Resist (rubber-band) when pulled past the open position to the left.
    const x = next >= 0 ? next : -(1 - 1 / (1 + (-next * 0.55) / 120)) * 120;
    node.style.transform = `translateX(${x}px)`;
  }, []);

  const endDrag = useCallback((event) => {
    const drag = dragRef.current;
    const node = ref.current;
    if (!drag || drag.id !== event.pointerId || !node) return;
    dragRef.current = null;
    if (!drag.active) { animateTo(drag.origin, "settle"); return; }
    const first = drag.samples[0];
    const last = drag.samples[drag.samples.length - 1];
    const velocity = last.t > first.t ? ((last.x - first.x) / (last.t - first.t)) * 1000 : 0; // px/s
    const projected = currentX(node) + (velocity / 1000) * 0.998 / (1 - 0.998);
    if (projected > node.offsetWidth * 0.5) {
      closingRef.current = true;
      animateTo(node.offsetWidth, "exit");
    } else {
      animateTo(0, "settle");
    }
  }, [animateTo]);

  return {
    ref,
    requestClose,
    handlers: { onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag, onTransitionEnd }
  };
}

function EventDetailDrawer({ event, activeBans, bansKnown, endedBans, actions, onClose, onInvestigate }) {
  const drawer = useDrawerGesture(onClose);
  const closeDrawer = drawer.requestClose;
  const ban = activeBans.find((item) => (item.ip || item.value) === event.ip);
  const status = getEventStatus(event, new Set(activeBans.map((item) => item.ip || item.value).filter(Boolean)), bansKnown, endedBans);
  useEffect(() => {
    const closeOnEscape = (keyboardEvent) => keyboardEvent.key === "Escape" && closeDrawer();
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [closeDrawer]);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  useEffect(() => { setPending(null); setResult(null); }, [event.ip]);
  const runAction = async (kind) => {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch(`/api/actions/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CrowdSec-Map-Action": "1" },
        body: JSON.stringify({ ip: event.ip })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setResult({ ok: true, text: kind === "allowlist" ? "IP added to the allowlist and decisions removed." : "Decisions deleted." });
      actions.onDone?.();
    } catch (error) {
      setResult({ ok: false, text: error.message });
    } finally {
      setBusy(false);
      setPending(null);
    }
  };
  const confirmText = {
    "delete-decision": `Delete all CrowdSec decisions for ${event.ip}? The IP can be banned again if it keeps attacking.`,
    allowlist: `Add ${event.ip} to the CrowdSec allowlist and remove its decisions? It will no longer be banned.`
  };
  return (
    <aside className="eventDrawer" ref={drawer.ref} {...drawer.handlers} aria-label={`Event details for ${event.ip}`}>
      <header><div><span>Selected event</span><h3>{event.ip}</h3><p>{event.country || "Unknown location"}{event.city ? ` · ${event.city}` : ""}</p></div><button type="button" onClick={closeDrawer} aria-label="Close event details"><X size={18} /></button></header>
      <div className="eventDrawerStatus"><span className={`eventStatus ${status.key}`}>{status.label}</span><time>{formatRelativeTime(event.createdAt)}</time></div>
      <dl><div><dt>Scenario</dt><dd>{readableScenario(event.scenario)}</dd></div><div><dt>Attempts</dt><dd>{event.count || 1}</dd></div><div><dt>Country</dt><dd>{event.country || "Unknown"}</dd></div><div><dt>ASN / provider</dt><dd>{event.asn || event.asName || "Not available"}</dd></div><div><dt>Decision</dt><dd>{ban?.type || event.decisionType || "observe"}</dd></div><div><dt>Detected</dt><dd>{new Date(event.createdAt).toLocaleString()}</dd></div></dl>
      {actions && (
        <div className="eventActions">
          {result && <p className={`eventActionResult ${result.ok ? "ok" : "error"}`} role="status">{result.text}</p>}
          {pending ? (
            <div className="eventActionConfirm">
              <p>{confirmText[pending]}</p>
              <div>
                <button type="button" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
                <button type="button" className="danger" disabled={busy} onClick={() => runAction(pending)}>{busy ? "Working…" : "Confirm"}</button>
              </div>
            </div>
          ) : (
            <div className="eventActionButtons">
              <button type="button" onClick={() => { setResult(null); setPending("delete-decision"); }}>Delete decision</button>
              {actions.allowlist && <button type="button" onClick={() => { setResult(null); setPending("allowlist"); }}>Add to allowlist</button>}
            </div>
          )}
        </div>
      )}
      <button type="button" className="investigateEvent" onClick={() => onInvestigate(event.ip)}>Investigate IP <ArrowUpRight size={16} /></button>
    </aside>
  );
}

function EventCollectionDrawer({ detail, activeBans, onClose, onInvestigate }) {
  const drawer = useDrawerGesture(onClose);
  const closeDrawer = drawer.requestClose;
  const banned = useMemo(() => new Set(activeBans.map((item) => item.ip || item.value).filter(Boolean)), [activeBans]);
  const sources = useMemo(() => groupEventSources(detail.attacks), [detail.attacks]);
  useEffect(() => {
    const closeOnEscape = (event) => event.key === "Escape" && closeDrawer();
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [closeDrawer]);
  return (
    <aside className="eventDrawer collectionDrawer" ref={drawer.ref} {...drawer.handlers} aria-label={detail.title}>
      <header><div><span>Event drill-down</span><h3>{detail.title}</h3><p>{detail.subtitle}</p></div><button type="button" onClick={closeDrawer} aria-label="Close event details"><X size={18} /></button></header>
      <div className="collectionSummary"><span><strong>{sources.length}</strong> source IPs</span><span><strong>{new Set(detail.attacks.map((item) => item.asn || item.asName).filter(Boolean)).size}</strong> ASNs</span><span><strong>{new Set(detail.attacks.map((item) => item.scenario).filter(Boolean)).size}</strong> scenarios</span></div>
      <div className="collectionSources">
        {sources.map((source) => <article key={source.ip}><div><strong>{source.ip}</strong><span>{source.country || "Unknown"} · {source.asn || "ASN unavailable"}</span><small>{source.scenarios.join(" · ")}</small></div><div><span className={`eventStatus ${banned.has(source.ip) ? "blocked" : "observed"}`}>{banned.has(source.ip) ? "Blocked" : `${source.attempts} attempts`}</span><button type="button" onClick={() => onInvestigate(source.ip)}>Investigate IP <ArrowUpRight size={14} /></button></div></article>)}
      </div>
    </aside>
  );
}

function groupEventSources(attacks) {
  const sources = new Map();
  for (const attack of attacks) {
    const ip = attack.ip || "unknown";
    const current = sources.get(ip) || { ip, country: attack.country, asn: attack.asn || attack.asName, attempts: 0, scenarios: new Set() };
    current.attempts += Number(attack.count) || 1;
    if (attack.scenario) current.scenarios.add(readableScenario(attack.scenario));
    sources.set(ip, current);
  }
  return [...sources.values()].map((source) => ({ ...source, scenarios: [...source.scenarios].slice(0, 3) })).sort((a, b) => b.attempts - a.attempts);
}

function buildTrendBuckets(attacks, bucketCount) {
  if (!attacks.length) return Array.from({ length: bucketCount }, (_, index) => ({ key: index, label: "—", count: 0, attacks: [] }));
  let newest = 0;
  let oldest = Number.POSITIVE_INFINITY;
  for (const item of attacks) {
    const timestamp = new Date(item.createdAt).getTime();
    if (!Number.isFinite(timestamp)) continue;
    newest = Math.max(newest, timestamp);
    oldest = Math.min(oldest, timestamp);
  }
  if (!Number.isFinite(oldest) || newest <= oldest) oldest = newest - 3600000;
  const rawStep = Math.max(60000, (newest - oldest) / bucketCount);
  const steps = [60000, 300000, 900000, 1800000, 3600000, 7200000, 10800000, 21600000, 43200000, 86400000];
  const step = steps.find((value) => value >= rawStep) || Math.ceil(rawStep / 86400000) * 86400000;
  const rangeEnd = Math.ceil(newest / step) * step;
  const rangeStart = rangeEnd - bucketCount * step;
  const spansMultipleDays = new Date(rangeStart).toDateString() !== new Date(rangeEnd - 1).toDateString();
  const buckets = Array.from({ length: bucketCount }, (_, index) => {
    const timestamp = rangeStart + index * step;
    const date = new Date(timestamp);
    return {
      key: timestamp,
      label: date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      dateLabel: spansMultipleDays ? date.toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit" }) : "",
      count: 0,
      attacks: []
    };
  });
  for (const item of attacks) {
    const timestamp = new Date(item.createdAt).getTime();
    if (!Number.isFinite(timestamp)) continue;
    const index = Math.min(bucketCount - 1, Math.max(0, Math.floor((timestamp - rangeStart) / step)));
    buckets[index].count += Number(item.count) || 1;
    buckets[index].attacks.push(item);
  }
  return buckets.reverse();
}

function buildFilterOptions(attacks) {
  const countriesSet = new Set();
  const scenariosSet = new Set();
  for (const item of attacks) {
    if (item.country) countriesSet.add(item.country);
    if (item.scenario) scenariosSet.add(item.scenario);
  }
  return { countries: [...countriesSet].sort(), scenarios: [...scenariosSet].sort() };
}

function filterAttacks(attacks, filters) {
  const needle = filters.query.trim().toLowerCase();
  const ageMs = filters.age === "15m" ? 900000 : filters.age === "1h" ? 3600000 : filters.age === "24h" ? 86400000 : 0;
  const now = Date.now();
  return attacks.filter((item) => {
    if (filters.country !== "all" && item.country !== filters.country) return false;
    if (filters.scenario !== "all" && item.scenario !== filters.scenario) return false;
    if (ageMs && now - new Date(item.createdAt).getTime() > ageMs) return false;
    if (!needle) return true;
    return [item.ip, item.country, item.scenario, item.asn, item.asName].some((value) => String(value || "").toLowerCase().includes(needle));
  });
}

function buildAnomaly(attacks) {
  if (attacks.length < 8) return "";
  const scenarios = groupCounts(attacks, "scenario");
  const top = scenarios[0];
  const totalAttempts = attacks.reduce((total, item) => total + Number(item.count || 1), 0);
  if (!top || !totalAttempts || top.count / totalAttempts < 0.45) return "";
  return `${readableScenario(top.label)} accounts for ${Math.round((top.count / totalAttempts) * 100)}% of the filtered attempts.`;
}

function readableScenario(value) {
  return String(value || "Unknown").replace(/^crowdsecurity\//, "").replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function Metric({ icon, label, value, onClick }) {
  const content = (
    <>
      {React.cloneElement(icon, { size: 18 })}
      <span>{label}</span>
      <strong>{value}</strong>
    </>
  );
  return onClick ? <button type="button" className="metric metricButton" onClick={onClick} title={`Open ${label}`}>{content}</button> : <div className="metric">{content}</div>;
}

function MetricDrilldownModal({ data, initialMode, onClose, onSelectIp }) {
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
          <div><h3 id="metric-detail-title">Live security details</h3><p>{rows.length} matching entries · {data?.source || "unknown"}</p></div>
          <button type="button" onClick={onClose} title="Close" aria-label="Close"><X size={18} /></button>
        </header>
        <div className="metricModalToolbar">
          <div className="segmented wide" role="group" aria-label="Metric detail mode">
            {[['bans', 'Active Bans'], ['alerts', 'Current Alerts'], ['countries', 'Countries'], ['scenarios', 'Scenarios']].map(([value, label]) => (
              <button type="button" className={mode === value ? "active" : ""} key={value} onClick={() => { setMode(value); setAlertFilter(null); }}>{label}</button>
            ))}
          </div>
          <label className="metricSearch"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search IP, country or scenario" /></label>
        </div>
        {alertFilter && <button type="button" className="filterChip" onClick={() => setAlertFilter(null)}>{alertFilter.value} <X size={13} /></button>}
        <div className="metricResultList">
          {visibleRows.map((item, index) => {
            if (mode === "countries" || mode === "scenarios") {
              return <button type="button" className="metricResultRow groupResult" key={item.label} onClick={() => openGroup(mode === "countries" ? "country" : "scenario", item.label)}><strong>{item.label || "unknown"}</strong><span>{item.count} log events</span></button>;
            }
            const ip = item.ip || item.value || "";
            return <button type="button" className="metricResultRow" key={`${item.id || ip}-${index}`} onClick={() => ip && onSelectIp(ip)} disabled={!ip}><time>{formatRelativeTime(item.createdAt)}</time><strong>{ip || "No IP"}</strong><span>{item.country || "??"}</span><span title={item.scenario}>{item.scenario || "unknown"}</span>{mode === "bans" ? <em>{item.duration || "active"}</em> : <em>{item.count || 1} events</em>}</button>;
          })}
          {visibleRows.length === 0 && <p className="metricEmpty">No matching entries.</p>}
        </div>
        <footer className="metricPager"><button type="button" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>Previous</button><span>Page {page + 1} / {pageCount}</span><button type="button" disabled={page + 1 >= pageCount} onClick={() => setPage((value) => value + 1)}>Next</button></footer>
      </section>
    </div>
  );
}

function Panel({ rankings, initialMode, storageKey, wide = false }) {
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
        <div className="rankSwitch" role="group" aria-label="Ranking mode">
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
        {items.length === 0 && <p className="empty">No data yet</p>}
        {visibleItems.map((item) => (
          <div className={isBanMode ? "rankRow banRow" : "rankRow"} key={item.label}>
            <span title={item.label}>{item.label}</span>
            {isBanMode ? (
              <em title={item.detail || item.meta || ""}>{item.meta || item.detail || "active"}</em>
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
              <em>{item.meta || item.detail || "active"}</em>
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

// Makes a failing data source impossible to miss: a red banner for real errors
// and an amber one when the app silently switched to sample data.
function DataSourceBanner({ error, sourceError, sampleFallback, warning, source }) {
  if (error) return <div className="dataBanner dataBannerError" role="alert"><strong>Could not load data.</strong> {error}</div>;
  if (sourceError) return <div className="dataBanner dataBannerError" role="alert"><strong>Data source "{source}" is not working, no live data is shown.</strong> {sourceError}</div>;
  if (sampleFallback) return <div className="dataBanner dataBannerWarn" role="alert"><strong>Showing sample data, not live attacks.</strong> {warning}</div>;
  return null;
}

function Toolbar({ view, setView, theme, setTheme, source, setSource, refreshSeconds, setRefreshSeconds, data, loading, onRefresh, onOpenHiddenMenu, onOpenSettings, onOpenChangelog, updateStatus, updateChecking, onCheckUpdate }) {
  const [sourceOpen, setSourceOpen] = useState(false);
  const [intervalOpen, setIntervalOpen] = useState(false);
  const hiddenMenuPressTimer = useRef(null);
  const displayedSource = data?.source || source || "...";
  const openHiddenMenu = (event) => {
    if (!event.shiftKey || !event.ctrlKey) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onOpenHiddenMenu();
  };
  const startHiddenMenuLongPress = (event) => {
    if (event.pointerType !== "touch") {
      return;
    }
    event.preventDefault();
    window.clearTimeout(hiddenMenuPressTimer.current);
    hiddenMenuPressTimer.current = window.setTimeout(() => {
      onOpenHiddenMenu();
    }, 3000);
  };
  const cancelHiddenMenuLongPress = () => {
    window.clearTimeout(hiddenMenuPressTimer.current);
    hiddenMenuPressTimer.current = null;
  };

  useEffect(() => cancelHiddenMenuLongPress, []);

  const title = view === "live" ? (data?.demoMode ? "Demo snapshot" : "Live attacks") : view === "history" ? "History" : view === "protection" ? "Protection" : view === "whitelists" ? "Whitelists" : "Block decisions";
  const subtitle = view === "live" ? `${data?.demoMode ? "Sanitized snapshot updated" : "Last update"} ${formatTime(data?.generatedAt)}` : view === "history" ? `Repeated sources ${formatTime(data?.generatedAt)}` : view === "protection" ? "Proxy access logs · no Grafana or Prometheus required" : view === "whitelists" ? "CrowdSec allowlists · IPs that are never banned" : "Enforcement data · not detected attacks";
  return (
    <header className={`toolbar ${view === "live" ? "toolbarLive" : "toolbarHistory"}`}>
      <div>
        <div className="titleLine">
          <h2>{title}</h2>
          {data?.publicTargetIp && <span title={`Public target IP: ${data.publicTargetIpSource || "unknown"}`}>{data.publicTargetIp}</span>}
        </div>
        <p>{subtitle}</p>
        <div className="toolbarVersionRow">
          <button type="button" className="versionLink toolbarVersion" onClick={onOpenChangelog} title="Show changelog">{APP_VERSION}</button>
          {updateStatus?.state === "update_available" && <a className="updateBadge" href={updateStatus.releaseUrl} target="_blank" rel="noreferrer" title={`Update available: v${updateStatus.latestVersion}`} aria-label={`Update available: v${updateStatus.latestVersion}`}><ArrowUpCircle size={16} /></a>}
          <UpdateCheckButton className="toolbarUpdateCheck" updateStatus={updateStatus} checking={updateChecking} onCheck={onCheckUpdate} size={15} />
        </div>
      </div>
      <div className="toolbarControls">
        {(view === "live" || view === "history") && <div className="toolbarStatus">
          {!data?.demoMode && <>
          <div className="toolbarMenuWrap">
            <span>Source</span>
            <button
              type="button"
              className="toolbarMenuTrigger sourceTrigger"
              onClick={() => {
                setSourceOpen((value) => !value);
                setIntervalOpen(false);
              }}
              aria-expanded={sourceOpen}
              aria-haspopup="menu"
              title="Data source"
            >
              <strong>{displayedSource}</strong>
            </button>
            {sourceOpen && (
              <div className="toolbarMenu sourceMenu" role="menu">
                {SOURCE_OPTIONS.map(([value, label]) => (
                  <button
                    type="button"
                    className={source === value ? "active" : ""}
                    key={value}
                    onClick={() => {
                      setSource(value);
                      setSourceOpen(false);
                    }}
                    role="menuitem"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          </>}
          <div className="toolbarMenuWrap">
            <span>Intervall</span>
            <button
              type="button"
              className="toolbarMenuTrigger intervalTrigger"
              onClick={() => {
                setIntervalOpen((value) => !value);
                setSourceOpen(false);
              }}
              aria-expanded={intervalOpen}
              aria-haspopup="menu"
              title="Refresh interval"
            >
              <Timer size={13} /> <strong>{formatRefreshInterval(refreshSeconds)}</strong>
            </button>
            {intervalOpen && (
              <div className="toolbarMenu intervalMenu" role="menu">
                {REFRESH_OPTIONS.map(([value, label]) => (
                  <button
                    type="button"
                    className={refreshSeconds === value ? "active" : ""}
                    key={value}
                    onClick={() => {
                      setRefreshSeconds(value);
                      setIntervalOpen(false);
                    }}
                    role="menuitem"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>}
        <div className="viewSwitch" role="group" aria-label="Dashboard view">
          <button
            type="button"
            className={view === "live" ? "active" : ""}
            onClick={() => setView("live")}
            title="Live map"
          >
            <MapIcon size={15} /> Live
          </button>
          <button
            type="button"
            className={view === "history" ? "active" : ""}
            onClick={() => setView("history")}
            title="History analysis"
          >
            <BarChart3 size={15} /> History
          </button>
          <button
            type="button"
            className={view === "protection" ? "active" : ""}
            onClick={() => setView("protection")}
            title="Protection statistics from access logs"
          >
            <ShieldCheck size={15} /> Protection
          </button>
          <button
            type="button"
            className={view === "decisions" ? "active" : ""}
            onClick={() => setView("decisions")}
            title="Block decisions"
          >
            <ShieldAlert size={15} /> Decisions
          </button>
          <button
            type="button"
            className={view === "whitelists" ? "active" : ""}
            onClick={() => setView("whitelists")}
            title="Allowlisted IPs"
          >
            <ShieldCheck size={15} /> Whitelists
          </button>
        </div>
        <button type="button" onClick={onRefresh} disabled={loading && (view === "live" || view === "history")} title="Refresh" aria-label="Refresh">
          <RefreshCcw size={17} className={loading ? "spin" : ""} />
        </button>
        <button type="button" className="settingsToggle" onClick={onOpenSettings} title="Settings" aria-label="Settings">
          <Settings size={17} />
        </button>
        <button
          type="button"
          className="themeToggle"
          onClick={() => setTheme((value) => value === "dark" ? "light" : "dark")}
          title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        >
          {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </div>
      {view === "history" && (
        <button
          type="button"
          className="hiddenMenuTrigger"
          onMouseDown={openHiddenMenu}
          onPointerDown={startHiddenMenuLongPress}
          onPointerUp={cancelHiddenMenuLongPress}
          onPointerCancel={cancelHiddenMenuLongPress}
          onPointerLeave={cancelHiddenMenuLongPress}
          onContextMenu={openHiddenMenu}
          title="π - Ctrl+Shift click or touch and hold for 3 seconds"
          aria-label="Hidden menu"
        >
          π
        </button>
      )}
    </header>
  );
}

// Minimal renderer for the subset of Markdown used in CHANGELOG.md.
function renderInline(text) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={index}>{part.slice(1, -1)}</code>;
    return part.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  });
}

function formatChangelogDate(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

function ChangelogModal({ onClose, updateStatus }) {
  const blocks = [];
  let list = null;
  changelogText.split("\n").forEach((line, index) => {
    const bullet = line.match(/^\s*[*-]\s+(.*)$/);
    if (bullet) {
      if (!list) { list = []; blocks.push(<ul key={`l${index}`}>{list}</ul>); }
      list.push(<li key={index}>{renderInline(bullet[1])}</li>);
      return;
    }
    list = null;
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      const Tag = `h${heading[1].length + 2}`;
      // release-please writes "## [0.7.0](compare-url) (2026-12-11)": show the date as its own muted label.
      const release = heading[1].length === 2 && heading[2].match(/^(.*?)\s*\((\d{4}-\d{2}-\d{2})\)\s*$/);
      blocks.push(release
        ? <Tag key={index} className="changelogRelease"><span>{renderInline(release[1])}</span><time dateTime={release[2]}>{formatChangelogDate(release[2])}</time></Tag>
        : <Tag key={index}>{renderInline(heading[2])}</Tag>);
    } else if (line.trim()) {
      blocks.push(<p key={index}>{renderInline(line)}</p>);
    }
  });
  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="hiddenMenuModal changelogModal" role="dialog" aria-modal="true" aria-labelledby="changelog-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div>
            <h3 id="changelog-title">Changelog</h3>
            <p>Running {APP_VERSION}</p>
          </div>
          <button type="button" onClick={onClose} title="Close" aria-label="Close">
            <X size={18} />
          </button>
        </header>
        {updateStatus?.state === "update_available" && <div className="updateNotice">
          <strong>Update available: v{updateStatus.latestVersion}</strong>
          {updateStatus.selfUpdate
            ? <SelfUpdate currentVersion={updateStatus.currentVersion} />
            : <span>Docker Compose: <code>docker compose pull &amp;&amp; docker compose up -d</code> · Unraid: Force Update</span>}
          <a href={updateStatus.releaseUrl} target="_blank" rel="noreferrer">Release notes</a>
        </div>}
        <div className="hiddenMenuContent changelogBody">{blocks}</div>
      </section>
    </div>
  );
}

const UPDATE_POLL_MS = 3000;
const UPDATE_TIMEOUT_MS = 3 * 60 * 1000;

// Triggers Watchtower, then reloads once the restarted app reports a new version.
function SelfUpdate({ currentVersion }) {
  const [phase, setPhase] = useState("idle");
  const [message, setMessage] = useState("");
  const timer = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; window.clearTimeout(timer.current); };
  }, []);

  const waitForRestart = (deadline) => {
    timer.current = window.setTimeout(async () => {
      try {
        const payload = await (await fetch("/api/system/update-status")).json();
        if (payload.currentVersion && payload.currentVersion !== currentVersion) {
          window.location.reload();
          return;
        }
      } catch {
        // The app is unreachable while its container is replaced.
      }
      if (!mounted.current) return;
      if (Date.now() < deadline) {
        waitForRestart(deadline);
        return;
      }
      setPhase("idle");
      setMessage("Still on the old version. The new image may not be published yet; check the Watchtower log.");
    }, UPDATE_POLL_MS);
  };

  const start = async () => {
    setPhase("running");
    setMessage("");
    try {
      const response = await fetch("/api/system/update", { method: "POST", headers: { "X-CrowdSec-Map-Action": "1" } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      if (mounted.current) waitForRestart(Date.now() + UPDATE_TIMEOUT_MS);
    } catch (error) {
      setPhase("idle");
      setMessage(error.message);
    }
  };

  return (
    <div className="selfUpdate">
      {phase === "idle" && <button type="button" onClick={() => setPhase("confirm")}>Update now</button>}
      {phase === "confirm" && <>
        <span>Watchtower replaces the container; the app is unreachable for a moment.</span>
        <button type="button" onClick={start}>Confirm update</button>
        <button type="button" onClick={() => setPhase("idle")}>Cancel</button>
      </>}
      {phase === "running" && <span role="status">Updating… the page reloads when the new version is up.</span>}
      {message && <span role="alert">{message}</span>}
    </div>
  );
}

// Circular-arrows button: asks the server for a fresh release check (no 6 h cache).
function UpdateCheckButton({ className, updateStatus, checking, onCheck, size }) {
  const [justChecked, setJustChecked] = useState(false);
  const wasChecking = useRef(false);
  useEffect(() => {
    const finished = wasChecking.current && !checking;
    wasChecking.current = checking;
    if (!finished) return undefined;
    setJustChecked(true);
    const timer = window.setTimeout(() => setJustChecked(false), 2500);
    return () => window.clearTimeout(timer);
  }, [checking]);
  const label = checking ? "Checking for updates…" : "Check for updates";
  const showCheck = justChecked && updateStatus?.state === "current";
  return (
    <button type="button" className={className} onClick={onCheck} disabled={checking} title={label} aria-label={label}>
      {showCheck ? <Check size={size} /> : <RefreshCcw size={size} className={checking ? "spin" : ""} />}
    </button>
  );
}

function SettingsModal({ updateStatus, updateChecking, onCheckUpdate, onOpenChangelog, hideInternal, setHideInternal, home, homeIsCustom, onHomeChange, onClose }) {
  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="hiddenMenuModal settingsModal" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div>
            <h3 id="settings-title">Settings</h3>
            <p>Saved in this browser</p>
          </div>
          <button type="button" onClick={onClose} title="Close" aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <div className="hiddenMenuContent">
          <div className="settingsRow settingsVersion">
            <span>Version <button type="button" className="versionLink" onClick={onOpenChangelog} title="Show changelog">{APP_VERSION}</button></span>
            {updateStatus?.state === "update_available" && <a className="updateBadge" href={updateStatus.releaseUrl} target="_blank" rel="noreferrer" aria-label={`Update available: v${updateStatus.latestVersion}`}><ArrowUpCircle size={14} /> v{updateStatus.latestVersion}</a>}
            {updateStatus?.state === "current" && <small>Up to date</small>}
            {updateStatus?.state === "unavailable" && <small>Check unavailable</small>}
            <UpdateCheckButton className="settingsUpdateCheck" updateStatus={updateStatus} checking={updateChecking} onCheck={onCheckUpdate} size={15} />
          </div>
          <label className="settingsRow">
            <input type="checkbox" checked={hideInternal} onChange={(event) => setHideInternal(event.target.checked)} />
            <span>
              <strong>Hide internal IPs</strong>
              <small>Excludes traffic from private and local addresses (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, IPv6 ::1, fc00::/7, fe80::/10) from Protection statistics and Live attacks.</small>
            </span>
          </label>
          <HomeLocationSetting home={home} isCustom={homeIsCustom} onChange={onHomeChange} />
        </div>
      </section>
    </div>
  );
}

function HomeLocationSetting({ home, isCustom, onChange }) {
  const [lat, setLat] = useState(String(home.latitude));
  const [lon, setLon] = useState(String(home.longitude));
  const projection = useMemo(() => geoEqualEarth().fitSize([1120, 590], { type: "Sphere" }), []);
  const path = useMemo(() => geoPath(projection), [projection]);
  const parsed = parseHomeInput(lat, lon);
  const preview = parsed || home;
  const previewPoint = projection([preview.longitude, preview.latitude]);

  useEffect(() => {
    setLat(String(home.latitude));
    setLon(String(home.longitude));
  }, [home.latitude, home.longitude]);

  function pickOnMap(event) {
    const svg = event.currentTarget;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const coordinates = projection.invert([point.x, point.y]);
    if (!coordinates || !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1])) return;
    const next = { latitude: Number(coordinates[1].toFixed(4)), longitude: Number(coordinates[0].toFixed(4)) };
    setLat(String(next.latitude));
    setLon(String(next.longitude));
    onChange(next);
  }

  return (
    <div className="settingsGroup">
      <strong>Home location</strong>
      <small>Click the map or enter latitude / longitude. Saved in this browser; overrides HOME_LAT / HOME_LON.</small>
      <svg className="homePicker" viewBox="0 0 1120 590" role="img" aria-label="Click to set the home location" onClick={pickOnMap}>
        <path className="sphere" d={path({ type: "Sphere" })} />
        {countries.map((country, index) => <path key={`${country.id || "country"}-${index}`} className="country" d={path(country)} />)}
        {previewPoint && (
          <>
            <circle className="homeRing" cx={previewPoint[0]} cy={previewPoint[1]} r="11" />
            <circle className="homeDot" cx={previewPoint[0]} cy={previewPoint[1]} r="4" />
          </>
        )}
      </svg>
      <div className="homeInputs">
        <label><span>Latitude</span><input type="text" inputMode="decimal" value={lat} onChange={(event) => setLat(event.target.value)} aria-invalid={!parsed} /></label>
        <label><span>Longitude</span><input type="text" inputMode="decimal" value={lon} onChange={(event) => setLon(event.target.value)} aria-invalid={!parsed} /></label>
        <button type="button" disabled={!parsed} onClick={() => parsed && onChange(parsed)}>Apply</button>
        <button type="button" disabled={!isCustom} onClick={() => onChange(null)}>Reset</button>
      </div>
      {!parsed && <small className="homeError">Latitude must be -90..90 and longitude -180..180.</small>}
    </div>
  );
}

function parseHomeInput(latValue, lonValue) {
  if (String(latValue).trim() === "" || String(lonValue).trim() === "") return null;
  const latitude = Number(String(latValue).trim().replace(",", "."));
  const longitude = Number(String(lonValue).trim().replace(",", "."));
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

function readStoredHome() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(HOME_STORAGE_KEY) || "null");
    return stored ? parseHomeInput(stored.latitude, stored.longitude) : null;
  } catch {
    return null;
  }
}

function withoutInternalAlerts(data) {
  if (!data?.alerts) return data;
  const alerts = data.alerts.filter((item) => !isInternalIp(item.ip));
  if (alerts.length === data.alerts.length) return data;
  return {
    ...data,
    alerts,
    activeBans: (data.activeBans || []).filter((ban) => !isInternalIp(ban.ip)),
    totals: {
      ...data.totals,
      alerts: alerts.length,
      countries: new Set(alerts.map((item) => item.country).filter(Boolean)).size,
      scenarios: new Set(alerts.map((item) => item.scenario).filter(Boolean)).size,
      bans: alerts.filter((item) => item.decisionType === "ban").length,
      activeBans: (data.activeBans || []).filter((ban) => !isInternalIp(ban.ip)).length
    }
  };
}

function readStoredHideInternal() {
  try {
    return window.localStorage.getItem(HIDE_INTERNAL_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function HiddenMenuModal({ onClose }) {
  const [summary, setSummary] = useState(null);
  const [lapiStatus, setLapiStatus] = useState(null);
  const [investigationSources, setInvestigationSources] = useState(null);
  const [updateStatus, setUpdateStatus] = useState(null);
  const [pathCopied, setPathCopied] = useState(false);
  const [error, setError] = useState("");

  const loadSummary = useCallback(async () => {
    setError("");
    try {
      const [summaryResponse, lapiResponse, investigationResponse, updateResponse] = await Promise.all([
        fetch("/api/access-log/summary?days=7"),
        fetch("/api/lapi/credentials/status"),
        fetch("/api/investigation/sources"),
        fetch("/api/system/update-status")
      ]);
      if (!summaryResponse.ok || !lapiResponse.ok || !investigationResponse.ok || !updateResponse.ok) {
        throw new Error(`HTTP ${!summaryResponse.ok ? summaryResponse.status : !lapiResponse.ok ? lapiResponse.status : !investigationResponse.ok ? investigationResponse.status : updateResponse.status}`);
      }
      const [summaryPayload, lapiPayload, investigationPayload, updatePayload] = await Promise.all([summaryResponse.json(), lapiResponse.json(), investigationResponse.json(), updateResponse.json()]);
      setSummary(summaryPayload);
      setLapiStatus(lapiPayload);
      setInvestigationSources(investigationPayload);
      setUpdateStatus(updatePayload);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const copyCredentialsPath = async () => {
    try {
      await navigator.clipboard.writeText(lapiStatus?.file || "");
      setPathCopied(true);
      window.setTimeout(() => setPathCopied(false), 1400);
    } catch {
      setPathCopied(false);
    }
  };

  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="hiddenMenuModal" role="dialog" aria-modal="true" aria-labelledby="hidden-menu-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div>
            <h3 id="hidden-menu-title">π</h3>
            <p>Demo visit log</p>
          </div>
          <button type="button" onClick={onClose} title="Close" aria-label="Close">
            <X size={18} />
          </button>
        </header>
        {error && <div className="warning">access-log: {error}</div>}
        {!error && !summary && <div className="modalLoading">Loading access log...</div>}
        {summary && (
          <div className="hiddenMenuContent">
            <div className="hiddenMenuStats">
              <Metric icon={<Activity />} label="24h visits" value={summary.visits24h || 0} />
              <Metric icon={<Crosshair />} label="Unique IPs" value={summary.uniqueIps || 0} />
              <Metric icon={<Timer />} label="Retention" value={`${summary.retentionDays}d`} />
            </div>
            {!summary.enabled && <div className="warning">Access log is disabled.</div>}
            <HiddenMenuList title="Top IPs" items={summary.topIps || []} />
            <HiddenMenuList title="Top countries" items={summary.topCountries || []} />
            <div className="hiddenRecent">
              <h4>Recent visits</h4>
              {(summary.recent || []).slice(0, 12).map((visit) => (
                <div className="hiddenRecentRow" key={`${visit.ts}-${visit.ip}-${visit.path}`}>
                  <time>{formatRelativeTime(visit.ts)}</time>
                  <strong title={visit.ip}>{visit.ip}</strong>
                  <span>{visit.country || "??"}</span>
                  <em title={visit.userAgent}>{visit.path}</em>
                </div>
              ))}
              {(summary.recent || []).length === 0 && <p>No visits logged yet.</p>}
            </div>
            {lapiStatus && <div className="hiddenRecent lapiCredentials">
              <h4>LAPI credentials</h4>
              <p>{lapiStatus.watcherConfigured ? "Watcher credentials configured" : "Watcher credentials not configured"} · {lapiStatus.decisionsConfigured ? "Decisions key configured" : "No Decisions key"}</p>
              <div className="lapiCredentialsPath">
                <code title={lapiStatus.file}>{lapiStatus.file}</code>
                <button type="button" onClick={copyCredentialsPath} title="Copy container path"><Copy size={14} /> {pathCopied ? "Copied" : "Copy path"}</button>
              </div>
              {lapiStatus.autoSetupEnabled && <p>Automatic setup runs on container start.</p>}
            </div>}
            {investigationSources && <div className="hiddenRecent investigationSources">
              <h4>Investigation log paths</h4>
              <p>{investigationSources.sources.length} readable source{investigationSources.sources.length === 1 ? "" : "s"} · Auto detect {investigationSources.autoDetectEnabled ? "enabled" : "disabled"}</p>
              {investigationSources.sources.map((source) => (
                <div className="investigationSourcePath" key={`${source.location}-${source.path}`}>
                  <span>{source.location}</span>
                  <code title={source.path}>{source.path}</code>
                </div>
              ))}
              {investigationSources.sources.length === 0 && <p>No readable log sources. Configured: {investigationSources.configuredPaths.join(", ") || "none"}</p>}
            </div>}
            {updateStatus && <div className="hiddenRecent updateStatus">
              <h4>Updates · GitHub releases</h4>
              <p className={`updateState ${updateStatus.state}`}>{updateStatus.state === "current" ? "Up to date" : updateStatus.state === "update_available" ? `Update available: v${updateStatus.latestVersion}` : updateStatus.state === "disabled" ? "Update check disabled (UPDATE_CHECK=false)" : "Check unavailable"}</p>
              {updateStatus.message && <p>{updateStatus.message}</p>}
              <p>Running: <code>v{updateStatus.currentVersion}</code>{updateStatus.latestVersion && <> · Latest: <a href={updateStatus.releaseUrl} target="_blank" rel="noreferrer"><code>v{updateStatus.latestVersion}</code></a></>}</p>
            </div>}
          </div>
        )}
      </section>
    </div>
  );
}

function HiddenMenuList({ title, items }) {
  return (
    <div className="hiddenMenuList">
      <h4>{title}</h4>
      {items.slice(0, 8).map((item) => (
        <div className="hiddenMenuListRow" key={item.label}>
          <span title={item.label}>{item.label}</span>
          <strong>{item.count}</strong>
        </div>
      ))}
      {items.length === 0 && <p>No data.</p>}
    </div>
  );
}

const PROTECTION_SORT_STORAGE_KEY = "crowdsec-map.protectionSort";

const PROTECTION_SORT_COLUMNS = [
  { key: "hostname", label: "Hostname", type: "text", value: (item) => item.hostname },
  { key: "processedRequests", label: "Requests", type: "number", value: (item) => item.processedRequests },
  { key: "httpBlockedRequests", label: "Blocked", type: "number", value: (item) => item.httpBlockedRequests },
  { key: "blockRate", label: "Rate", type: "number", value: (item) => item.blockRate },
];

function ProtectionView({ refreshSignal, onSelectIp, hideInternal }) {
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

function WhitelistsView({ onSelectIp, refreshSeconds, refreshSignal }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/allowlists");
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setData(payload);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const [newIp, setNewIp] = useState("");
  const [adding, setAdding] = useState(false);
  const [addResult, setAddResult] = useState(null);
  const addIp = async (event) => {
    event.preventDefault();
    const ip = newIp.trim();
    if (!ip) return;
    setAdding(true);
    setAddResult(null);
    try {
      const response = await fetch("/api/actions/allowlist", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CrowdSec-Map-Action": "1" },
        body: JSON.stringify({ ip })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setAddResult({ ok: true, text: `${ip} added to ${payload.allowlist || "the allowlist"}; existing decisions removed.` });
      setNewIp("");
      load();
    } catch (addError) {
      setAddResult({ ok: false, text: addError.message });
    } finally {
      setAdding(false);
    }
  };

  const [confirming, setConfirming] = useState(null);
  const [removing, setRemoving] = useState(false);
  const removeEntry = async (listName, value) => {
    setRemoving(true);
    setAddResult(null);
    try {
      const response = await fetch("/api/actions/allowlist-remove", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CrowdSec-Map-Action": "1" },
        body: JSON.stringify({ list: listName, value })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setAddResult({ ok: true, text: `${value} removed from ${listName}.` });
      load();
    } catch (removeError) {
      setAddResult({ ok: false, text: removeError.message });
    } finally {
      setRemoving(false);
      setConfirming(null);
    }
  };

  useEffect(() => { load(); }, [load, refreshSignal]);
  useEffect(() => {
    const interval = window.setInterval(load, refreshSeconds * 1000);
    return () => window.clearInterval(interval);
  }, [load, refreshSeconds]);

  return (
    <section className="decisionsView whitelistsView">
      <div className="decisionsSummary">
        <Metric icon={<ShieldCheck />} label="Allowlists" value={data?.lists?.length || 0} />
        <Metric icon={<Search />} label="Allowlisted entries" value={data?.total || 0} />
      </div>
      {data?.available && data.actionsEnabled && (
        <form className="whitelistAddForm" onSubmit={addIp}>
          <input value={newIp} onChange={(event) => setNewIp(event.target.value)} placeholder="IP address to allowlist, e.g. 203.0.113.7" aria-label="IP address to allowlist" spellCheck="false" />
          <button type="submit" disabled={adding || !newIp.trim()}>{adding ? "Adding…" : "Add to cs_map_allow"}</button>
        </form>
      )}
      {addResult && <p className={`eventActionResult ${addResult.ok ? "ok" : "error"}`} role="status">{addResult.text}</p>}
      {error && <div className="warning">whitelists: {error}</div>}
      {!error && data?.warning && <div className="warning">{data.warning}</div>}
      {!error && loading && !data && <div className="modalLoading">Loading CrowdSec allowlists...</div>}
      {data?.available && data.lists.length === 0 && <p className="empty">No allowlists found</p>}
      {data?.lists?.map((list) => (
        <div className="decisionsTableWrap whitelistList" key={list.name}>
          <h3>{list.name} <small>{list.items.length} {list.items.length === 1 ? "entry" : "entries"}</small></h3>
          {list.description && <p className="whitelistDescription">{list.description}</p>}
          {list.error && <div className="warning">{list.error}</div>}
          {list.items.length > 0 && (
            <table className="decisionsTable">
              <thead><tr><th>Value</th><th>Description</th><th>Added</th><th>Expires</th>{data.actionsEnabled && <th></th>}</tr></thead>
              <tbody>
                {list.items.map((item) => (
                  <tr className={isIpv4(item.value) ? "clickableRow" : ""} key={item.value} onClick={() => isIpv4(item.value) && onSelectIp(item.value)}>
                    <td><strong>{item.value}</strong></td>
                    <td>{item.description || "–"}</td>
                    <td>{item.createdAt ? new Date(item.createdAt).toLocaleString() : "–"}</td>
                    <td>{item.expiration && !item.expiration.startsWith("0001") ? new Date(item.expiration).toLocaleString() : "never"}</td>
                    {data.actionsEnabled && (
                      <td className="whitelistRemoveCell" onClick={(event) => event.stopPropagation()}>
                        {confirming?.list === list.name && confirming.value === item.value ? (
                          <span className="whitelistConfirm">
                            Remove?
                            <button type="button" className="danger" disabled={removing} onClick={() => removeEntry(list.name, item.value)}>{removing ? "…" : "Yes"}</button>
                            <button type="button" disabled={removing} onClick={() => setConfirming(null)}>No</button>
                          </span>
                        ) : (
                          <button type="button" className="whitelistRemove" aria-label={`Remove ${item.value} from ${list.name}`} title="Remove from allowlist" onClick={() => setConfirming({ list: list.name, value: item.value })}>Remove</button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
    </section>
  );
}

function DecisionsView({ onSelectIp, refreshSeconds, refreshSignal }) {
  const [decisions, setDecisions] = useState(null);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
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
  }, [appliedQuery, direction, offset, sort]);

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

      <DecisionBlockedIpSummary total={decisions?.uniqueBlockedIps || 0} origins={decisions?.blockedIpsByOrigin || []} />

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

function DecisionBlockedIpSummary({ total, origins }) {
  return (
    <section className="decisionBlockedIpSummary" aria-label="Blocked IP address summary">
      <Metric icon={<ShieldAlert />} label="Blocked IP addresses" value={total} />
      <div className="decisionBlockedIpOrigins" aria-label="Blocked IP addresses by decision origin">
        {origins.map((origin) => <div className={`decisionOrigin decisionOrigin--${origin.key}`} key={origin.key}><span>{origin.label}</span><strong>{origin.count}</strong></div>)}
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

const HISTORY_SORT_STORAGE_KEY = "crowdsec-map.historySort";
const EVENT_SORT_STORAGE_KEY = "crowdsec-map.eventSort";

const HISTORY_SORT_COLUMNS = [
  { key: "label", type: "text", value: (item) => item.label },
  { key: "daysSeen", label: "Days", type: "number", value: (item) => item.daysSeen },
  { key: "alerts", label: "Log events", type: "number", value: (item) => item.alerts },
  { key: "ipCount", label: "IPs", type: "number", value: (item) => item.ipCount },
  { key: "lastSeen", label: "Last seen", type: "time", value: (item) => item.lastSeen },
  { key: "topScenario", label: "Top scenario", type: "text", value: (item) => item.topScenario },
  { key: "topCountry", label: "Country", type: "text", value: (item) => item.topCountry },
];

function readStoredTableSort(storageKey, columns) {
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey) || "null");
    if (stored && columns.some((column) => column.key === stored.key) && (stored.direction === "asc" || stored.direction === "desc")) {
      return stored;
    }
  } catch {
    // Storage unavailable or invalid: fall back to the default order.
  }
  return null;
}

function toTableSortValue(column, item) {
  const raw = column.value(item);
  if (column.type === "number") {
    const number = Number(raw);
    return raw !== "" && raw != null && Number.isFinite(number) ? number : null;
  }
  if (column.type === "time") {
    const time = raw ? new Date(raw).getTime() : NaN;
    return Number.isFinite(time) ? time : null;
  }
  if (column.type === "ip") {
    const parts = String(raw || "").trim().split(".");
    if (parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part))) {
      return parts.reduce((total, part) => total * 256 + Number(part), 0);
    }
  }
  const text = raw == null ? "" : String(raw).trim();
  return text || null;
}

function sortTableItems(items, sort, columns) {
  const column = sort && columns.find((entry) => entry.key === sort.key);
  if (!column) {
    return items;
  }
  const factor = sort.direction === "asc" ? 1 : -1;
  return items
    .map((item, index) => ({ item, index, value: toTableSortValue(column, item) }))
    .sort((a, b) => {
      // Missing values always go last, regardless of direction.
      if (a.value == null || b.value == null) {
        if (a.value == null && b.value == null) {
          return a.index - b.index;
        }
        return a.value == null ? 1 : -1;
      }
      let result;
      if (typeof a.value === "number" && typeof b.value === "number") {
        result = a.value - b.value;
      } else if (typeof a.value === "number" || typeof b.value === "number") {
        // Mixed IPv4 / non-IPv4 values: IPv4 addresses first.
        result = typeof a.value === "number" ? -1 : 1;
      } else {
        result = a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: "base" });
      }
      return result === 0 ? a.index - b.index : result * factor;
    })
    .map((entry) => entry.item);
}

function useTableSort(storageKey, columns) {
  const [sort, setSort] = useState(() => readStoredTableSort(storageKey, columns));

  useEffect(() => {
    try {
      if (sort) {
        window.localStorage.setItem(storageKey, JSON.stringify(sort));
      } else {
        window.localStorage.removeItem(storageKey);
      }
    } catch {
      // Ignore storage errors; sorting still works for this session.
    }
  }, [sort, storageKey]);

  const toggleSort = useCallback((column) => {
    setSort((current) => {
      if (current?.key === column.key) {
        return { key: column.key, direction: current.direction === "asc" ? "desc" : "asc" };
      }
      // Same as the Decisions table: a new column always starts ascending.
      return { key: column.key, direction: "asc" };
    });
  }, []);

  return [sort, toggleSort];
}

// Shared sort button for table headers; the Decisions table is the reference look and behaviour.
function SortButton({ label, active, direction, onClick }) {
  return (
    <button type="button" className={`tableSortButton${active ? " active" : ""}`} onClick={onClick} aria-label={`Sort by ${label}`}>
      <span>{label}</span>
      {active && (direction === "asc" ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
    </button>
  );
}

function SortableHeader({ column, label = column.label, sort, onSort }) {
  const active = sort?.key === column.key;
  return (
    <th aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>
      <SortButton
        label={label}
        active={active}
        direction={sort?.direction}
        onClick={(event) => {
          event.stopPropagation();
          onSort(column);
        }}
      />
    </th>
  );
}

function HistoryView() {
  const [days, setDays] = useState(30);
  const [groupBy, setGroupBy] = useState("cidr24");
  const [history, setHistory] = useState(null);
  const [selectedIp, setSelectedIp] = useState("");
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sort, toggleSort] = useTableSort(HISTORY_SORT_STORAGE_KEY, HISTORY_SORT_COLUMNS);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ days: String(days), groupBy });
      const response = await fetch(`/api/history?${params}`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      setHistory(await response.json());
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [days, groupBy]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const maxAlerts = Math.max(...(history?.items || []).map((item) => item.alerts), 1);
  const sortedItems = useMemo(() => sortTableItems(history?.items || [], sort, HISTORY_SORT_COLUMNS), [history, sort]);

  return (
    <section className="historyView">
      <div className="historyControls">
        <div className="segmented" role="group" aria-label="History time range">
          {HISTORY_DAYS_OPTIONS.map((value) => (
            <button
              type="button"
              className={days === value ? "active" : ""}
              key={value}
              onClick={() => setDays(value)}
            >
              {value}d
            </button>
          ))}
        </div>
        <div className="segmented wide" role="group" aria-label="History grouping">
          {HISTORY_GROUP_OPTIONS.map(([value, label]) => (
            <button
              type="button"
              className={groupBy === value ? "active" : ""}
              key={value}
              onClick={() => setGroupBy(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="historyRefresh" onClick={loadHistory} disabled={loading} title="Refresh history">
          <RefreshCcw size={16} className={loading ? "spin" : ""} />
        </button>
      </div>

      <div className="historySummary">
        <Metric icon={<BarChart3 />} label="Groups" value={history?.items?.length || 0} />
        <Metric icon={<Activity />} label="Recorded Alerts" value={history?.matchedEvents || 0} />
        <Metric icon={<Timer />} label="Window" value={`${history?.days || days}d`} />
      </div>

      <p className="historySourceNote">Recorded locally by CrowdSec Map. This archive can include alerts that CrowdSec no longer retains.</p>

      <div className="historyTableWrap">
        {error && <div className="warning">{error}</div>}
        {!error && history?.items?.length === 0 && (
          <div className="historyEmpty">
            <strong>No history yet</strong>
            <span>History starts filling when live data is refreshed.</span>
          </div>
        )}
        {history?.items?.length > 0 && (
          <table className="historyTable">
            <thead>
              <tr>
                {HISTORY_SORT_COLUMNS.map((column) => (
                  <SortableHeader
                    key={column.key}
                    column={column}
                    label={column.key === "label" ? getHistoryGroupLabel(groupBy) : column.label}
                    sort={sort}
                    onSort={toggleSort}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {sortedItems.map((item) => {
                const isIpRow = groupBy === "ip" && isIpv4(item.label);
                const isGroupRow = !isIpRow;
                return (
                <tr
                  className={isIpRow || isGroupRow ? "clickableRow" : ""}
                  key={item.label}
                  onClick={() => {
                    if (isIpRow) {
                      setSelectedIp(item.label);
                      return;
                    }
                    setSelectedGroup({ groupBy, label: item.label });
                  }}
                >
                  <td>
                    <strong title={item.label}>{item.label}</strong>
                    <div className="historyBar"><i style={{ width: `${Math.max(4, (item.alerts / maxAlerts) * 100)}%` }} /></div>
                  </td>
                  <td>{item.daysSeen}/{history.days}</td>
                  <td>{item.alerts}</td>
                  <td>{item.ipCount}</td>
                  <td title={item.lastSeen}>{formatRelativeTime(item.lastSeen)}</td>
                  <td title={item.topScenario}>{item.topScenario}</td>
                  <td>{item.topCountry}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {selectedIp && (
        <IpDetailModal
          days={days}
          ip={selectedIp}
          onClose={() => setSelectedIp("")}
        />
      )}
      {selectedGroup && (
        <GroupDetailModal
          days={days}
          group={selectedGroup}
          onClose={() => setSelectedGroup(null)}
          onSelectIp={(ip) => {
            setSelectedGroup(null);
            setSelectedIp(ip);
          }}
        />
      )}
    </section>
  );
}

function GroupDetailModal({ group, days, onClose, onSelectIp }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        days: String(days),
        groupBy: group.groupBy,
        label: group.label
      });
      const response = await fetch(`/api/history/group?${params}`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      setDetail(await response.json());
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [days, group.groupBy, group.label]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const maxAlerts = Math.max(...(detail?.items || []).map((item) => item.alerts), 1);

  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="ipModal groupModal" role="dialog" aria-modal="true" aria-labelledby="group-detail-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div>
            <h3 id="group-detail-title">{group.label}</h3>
            <p>{getHistoryGroupLabel(group.groupBy)} · {days}d window · select an IP for cscli details</p>
          </div>
          <button type="button" onClick={onClose} title="Close" aria-label="Close">
            <X size={18} />
          </button>
        </header>

        {error && <div className="warning">{error}</div>}
        {loading && <div className="modalLoading">Loading group IPs...</div>}
        {!loading && detail && (
          <>
            <div className="ipSummaryGrid">
              <Metric icon={<BarChart3 />} label="IPs" value={detail.items.length || 0} />
              <Metric icon={<Activity />} label="Recorded Alerts" value={detail.matchedEvents || 0} />
              <Metric icon={<Timer />} label="Window" value={`${detail.days}d`} />
            </div>

            <div className="groupIpList">
              {detail.items.length === 0 ? (
                <p>No IPs found in the selected window.</p>
              ) : (
                detail.items.map((item) => (
                  <button type="button" className="groupIpRow" key={item.ip} onClick={() => onSelectIp(item.ip)}>
                    <span>
                      <strong>{item.ip}</strong>
                      <i style={{ width: `${Math.max(4, (item.alerts / maxAlerts) * 100)}%` }} />
                    </span>
                    <em>{item.alerts} log events</em>
                    <small>{item.daysSeen}/{detail.days} days</small>
                    <small title={item.topScenario}>{item.topScenario}</small>
                    <small>{item.topCountry}</small>
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function IpDetailModal({ ip, days, onClose }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [commandCopied, setCommandCopied] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ days: String(days) });
      const response = await fetch(`/api/history/ip/${encodeURIComponent(ip)}?${params}`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      setDetail(await response.json());
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [days, ip]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const copyRaw = async () => {
    try {
      await navigator.clipboard.writeText(detail?.cscli || "");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(detail?.cscliCommand || "");
      setCommandCopied(true);
      window.setTimeout(() => setCommandCopied(false), 1400);
    } catch {
      setCommandCopied(false);
    }
  };

  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="ipModal" role="dialog" aria-modal="true" aria-labelledby="ip-detail-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div>
            <h3 id="ip-detail-title">{ip}</h3>
            <p>{days}d history window · CrowdSec raw details</p>
          </div>
          <button type="button" onClick={onClose} title="Close" aria-label="Close">
            <X size={18} />
          </button>
        </header>

        {error && <div className="warning">{error}</div>}
        {loading && <div className="modalLoading">Loading IP details...</div>}
        {!loading && detail && (
          <>
            <div className="ipSummaryGrid">
              <Metric icon={<Activity />} label="Log Events" value={detail.alerts || 0} />
              <Metric icon={<BarChart3 />} label="Recorded Alerts" value={detail.events || 0} />
              <Metric icon={<Timer />} label="Days seen" value={`${detail.daysSeen || 0}/${detail.days}`} />
            </div>

            <div className="ipMetaGrid">
              <div>
                <span>ASN</span>
                <strong title={detail.topAsName}>{detail.topAsName}</strong>
              </div>
              <div>
                <span>Top scenario</span>
                <strong title={detail.topScenario}>{detail.topScenario}</strong>
              </div>
              <div>
                <span>Country</span>
                <strong>{detail.topCountry}</strong>
              </div>
              <div>
                <span>Last seen</span>
                <strong title={detail.lastSeen}>{formatRelativeTime(detail.lastSeen)}</strong>
              </div>
            </div>

            <IpLookupBlock ip={ip} />

            <InvestigationBlock ip={ip} days={days} />

            <div className="recentEvents">
              <h4>Recent alerts</h4>
              {detail.recentEvents.length === 0 ? (
                <p>No alerts in the selected history window.</p>
              ) : (
                <div className="eventList">
                  {detail.recentEvents.slice(0, 10).map((event) => (
                    <div className="eventRow" key={`${event.seenAt}-${event.scenario}-${event.count}`}>
                      <time>{formatRelativeTime(event.seenAt)}</time>
                      <strong>{event.count}</strong>
                      <span title={event.scenario}>{event.scenario}</span>
                      <em>{event.country}</em>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rawBlock">
              <div className="rawHeader">
                <div>
                  <h4>cscli raw details</h4>
                  <p>{detail.note}</p>
                </div>
                <div className="rawActions">
                  <button type="button" onClick={loadDetail} disabled={loading} title="Refresh IP details">
                    <RefreshCcw size={15} className={loading ? "spin" : ""} />
                  </button>
                  <button type="button" onClick={copyRaw} disabled={!detail.cscli} title="Copy raw output">
                    <Copy size={15} /> {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
              {detail.cscliWarning && <div className="warning">cscli: {detail.cscliWarning}</div>}
              <div className="rawCommand">
                <code>{detail.cscliCommand || "cscli command unavailable"}</code>
                <button type="button" onClick={copyCommand} disabled={!detail.cscliCommand} title="Copy cscli command">
                  <Copy size={14} /> {commandCopied ? "Copied" : "Copy command"}
                </button>
              </div>
              <pre>{detail.cscli || "No cscli output for this IP."}</pre>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function InvestigationBlock({ ip, days }) {
  const [investigation, setInvestigation] = useState(null);
  const [selectedSource, setSelectedSource] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lineLimit, setLineLimit] = useState(50);

  const loadInvestigation = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        days: String(days),
        maxLines: String(clampLineLimit(lineLimit))
      });
      const response = await fetch(`/api/investigation/ip/${encodeURIComponent(ip)}?${params}`);
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }
      setInvestigation(payload);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [days, ip, lineLimit]);

  useEffect(() => {
    setInvestigation(null);
    setError("");
  }, [days, ip]);

  return (
    <div className="investigationBlock">
      <div className="investigationHeader">
        <div>
          <h4><Search size={15} /> Investigation</h4>
          <p>Checks configured host logs for this IP in the selected {days}d window.</p>
        </div>
        <div className="investigationRunControls">
          <label>
            <span>Lines</span>
            <input
              type="number"
              min="1"
              max="200"
              step="1"
              value={lineLimit}
              onChange={(event) => setLineLimit(event.target.value)}
              onBlur={() => setLineLimit(clampLineLimit(lineLimit))}
              aria-label="Investigation sample lines"
            />
          </label>
          <button type="button" onClick={loadInvestigation} disabled={loading}>
            <RefreshCcw size={14} className={loading ? "spin" : ""} /> Run
          </button>
        </div>
      </div>

      {error && <div className="warning">investigation: {error}</div>}
      {!investigation && !error && (
        <p className="investigationHint">Inspired by csfind: compare CrowdSec context with Zoraxy, Authelia, Proxmox, or other mounted logs.</p>
      )}
      {investigation && (
        <>
          {investigation.warning && <div className="warning">investigation: {investigation.warning}</div>}
          <div className="investigationGrid">
            <div>
              <span>Hits</span>
              <strong>{investigation.totalHits}</strong>
            </div>
            <div>
              <span>'403 (Forbidden)'</span>
              <strong>{investigation.totalForbidden}</strong>
            </div>
            <div title={buildActiveBanTitle(investigation.activeBans)}>
              <span>Active Bans</span>
              <strong>{investigation.activeBans?.count || 0}</strong>
            </div>
            <div title={buildActiveBanTitle(investigation.activeBans)}>
              <span>Ban since</span>
              <strong>{formatBanSince(investigation.activeBans?.since)}</strong>
            </div>
            <div title={buildActiveBanTitle(investigation.activeBans)}>
              <span>Remaining</span>
              <strong>{formatBanRemaining(investigation.activeBans?.remaining)}</strong>
            </div>
            <div>
              <span>Files</span>
              <strong>{investigation.scannedFiles}/{investigation.availableFiles}</strong>
            </div>
          </div>

          {investigation.sources.length > 0 && (
            <div className="investigationSources">
              {investigation.sources.map((source) => (
                <details key={source.path} open={source.hits > 0}>
                  <summary>
                    <strong title={source.path}>{source.name}</strong>
                    <span>
                      {source.hits > 0 && (
                        <button type="button" onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setSelectedSource(source);
                        }}>
                          <Search size={14} /> Deep investigation
                        </button>
                      )}
                      {source.hits} hits · {source.forbidden} '403 (Forbidden)'
                    </span>
                  </summary>
                  {source.error && <div className="warning">{source.error}</div>}
                  {source.sampledLines.length > 0 ? (
                    <pre>{source.sampledLines.join("\n")}</pre>
                  ) : (
                    <p>No matching sample lines in this window.</p>
                  )}
                </details>
              ))}
            </div>
          )}
        </>
      )}
      {selectedSource && (
        <InvestigationLogModal
          activeBans={investigation?.activeBans}
          days={days}
          ip={ip}
          sources={investigation?.sources || []}
          source={selectedSource}
          onSelectSource={setSelectedSource}
          onClose={() => setSelectedSource(null)}
        />
      )}
    </div>
  );
}

function InvestigationLogModal({ ip, days, source, sources, activeBans, onSelectSource, onClose }) {
  const [lines, setLines] = useState([]);
  const [summary, setSummary] = useState(null);
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("newest");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [timestampWarning, setTimestampWarning] = useState(null);
  const [nextOffset, setNextOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadLines = useCallback(async ({ offset = 0, reset = false } = {}) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        days: String(days),
        path: source.path,
        offset: String(offset),
        limit: "200",
        filter,
        sort,
        search: appliedSearch
      });
      const response = await fetch(`/api/investigation/ip/${encodeURIComponent(ip)}/log-lines?${params}`);
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }
      setSummary(payload);
      setNextOffset(payload.nextOffset);
      setLines((current) => reset ? payload.lines : [...current, ...payload.lines]);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, days, filter, ip, sort, source.path]);

  useEffect(() => {
    setLines([]);
    setNextOffset(0);
    setTimestampWarning(null);
    loadLines({ offset: 0, reset: true });
  }, [appliedSearch, filter, loadLines, sort, source.path]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const applySearch = (event) => {
    event.preventDefault();
    setAppliedSearch(search.trim());
  };
  const banSinceSearch = activeBans?.since ? formatBanSinceExact(activeBans.since) : "";

  const applyBanSinceSearch = ({ force = false } = {}) => {
    const warning = buildZoraxyTimestampWarning(source, sources, banSinceSearch);
    if (warning && !force) {
      setTimestampWarning(warning);
      return;
    }
    setTimestampWarning(null);
    setSearch(banSinceSearch);
    setAppliedSearch(banSinceSearch);
  };

  const openMatchingZoraxyLog = () => {
    if (!timestampWarning?.matchingSource) {
      return;
    }
    setTimestampWarning(null);
    setSearch(banSinceSearch);
    setAppliedSearch(banSinceSearch);
    onSelectSource(timestampWarning.matchingSource);
  };

  const clearTimestampSearch = () => {
    setTimestampWarning(null);
    setSearch("");
    setAppliedSearch("");
  };

  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="ipModal investigationLogModal" role="dialog" aria-modal="true" aria-labelledby="investigation-log-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div>
            <h3 id="investigation-log-title">{source.name}</h3>
            <div className="logModalMeta">
              <span>{ip} · {days}d window · {summary?.filteredHits ?? source.hits} matching lines</span>
              {banSinceSearch && (
                <>
                  <span>· ban since: {banSinceSearch}</span>
                  <button type="button" onClick={() => applyBanSinceSearch()}>
                    Use timestamp
                  </button>
                </>
              )}
            </div>
          </div>
          <button type="button" onClick={onClose} title="Close" aria-label="Close">
            <X size={18} />
          </button>
        </header>

        {timestampWarning && (
          <div className="logTimestampWarning" role="alert">
            <div>
              <strong>Timestamp does not match this Zoraxy log.</strong>
              <span>{timestampWarning.message}</span>
            </div>
            <div>
              {timestampWarning.matchingSource && (
                <button type="button" onClick={openMatchingZoraxyLog}>
                  Open {timestampWarning.matchingSource.name}
                </button>
              )}
              <button type="button" onClick={() => applyBanSinceSearch({ force: true })}>
                Filter anyway
              </button>
              <button type="button" onClick={clearTimestampSearch}>
                Clear timestamp
              </button>
            </div>
          </div>
        )}

        <form className="logLineControls" onSubmit={applySearch}>
          <label>
            <span>Search</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="path, router, origin..." />
          </label>
          <label>
            <span>Filter</span>
            <select value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option value="all">All</option>
              <option value="forbidden">403 only</option>
              <option value="non-forbidden">Non-403</option>
            </select>
          </label>
          <label>
            <span>Sort</span>
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
          <button type="submit">Apply</button>
        </form>

        {error && <div className="warning">log-lines: {error}</div>}
        {summary && (
          <div className="logLineMeta">
            <span>{summary.totalHits} hits</span>
            <span>{summary.totalForbidden} '403 (Forbidden)'</span>
            <span>{summary.filteredHits} after filter</span>
            <span>showing {lines.length}</span>
          </div>
        )}

        <div className="logLineList">
          {lines.length === 0 && !loading && <p>No log lines match the current filters.</p>}
          {lines.map((item, index) => (
            <div className={item.forbidden ? "logLineRow forbidden" : "logLineRow"} key={`${item.timestamp}-${index}-${item.line}`}>
              <span>{item.forbidden ? "403" : "OK"}</span>
              <code>{item.line}</code>
            </div>
          ))}
        </div>

        <div className="logLineFooter">
          <button type="button" onClick={() => loadLines({ offset: nextOffset || 0 })} disabled={loading || nextOffset === null}>
            <RefreshCcw size={14} className={loading ? "spin" : ""} /> {nextOffset === null ? "All loaded" : "Load more"}
          </button>
        </div>
      </section>
    </div>
  );
}

function clampLineLimit(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 50;
  }
  return Math.max(1, Math.min(200, Math.round(number)));
}

function buildZoraxyTimestampWarning(source, sources, timestamp) {
  const sourceMonth = parseZoraxyLogMonth(source?.name);
  const timestampMonth = parseTimestampMonth(timestamp);
  if (!sourceMonth || !timestampMonth || sourceMonth.key === timestampMonth.key) {
    return null;
  }

  const matchingSource = sources.find((candidate) => parseZoraxyLogMonth(candidate.name)?.key === timestampMonth.key);
  const message = matchingSource
    ? `The timestamp is from ${formatYearMonth(timestampMonth)}, but ${source.name} is ${formatYearMonth(sourceMonth)}.`
    : `The timestamp is from ${formatYearMonth(timestampMonth)}, but ${source.name} is ${formatYearMonth(sourceMonth)}. No matching Zoraxy log was found.`;

  return {
    message,
    matchingSource
  };
}

function parseZoraxyLogMonth(name) {
  const match = String(name || "").match(/^zr_(\d{4})-(\d{1,2})\.log$/i);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }
  return {
    year,
    month,
    key: year * 100 + month
  };
}

function parseTimestampMonth(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-\d{2}/);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }
  return {
    year,
    month,
    key: year * 100 + month
  };
}

function formatYearMonth(value) {
  return `${value.year}-${String(value.month).padStart(2, "0")}`;
}

function formatBanSince(value) {
  return formatBanSinceCompact(value);
}

function formatBanSinceCompact(value) {
  if (!value) {
    return "none";
  }

  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) {
    return value;
  }

  const totalMinutes = Math.max(0, Math.round((Date.now() - timestamp) / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return `${hours}h ${pad2(minutes)}m ago`;
  }
  return `${minutes}m ago`;
}

function formatBanSinceExact(value) {
  if (!value) {
    return "none";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return [
    date.getFullYear(),
    pad2(date.getMonth() + 1),
    pad2(date.getDate())
  ].join("-") + ` ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function formatBanRemaining(value) {
  const seconds = parseDurationSeconds(value);
  if (!Number.isFinite(seconds)) {
    return value ? `${value} left` : "none";
  }

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${pad2(minutes)}m left`;
}

function buildActiveBanTitle(activeBans) {
  if (activeBans?.warning) {
    return `Active ban lookup failed: ${activeBans.warning}`;
  }
  if (!activeBans?.items?.length) {
    return "No active ban for this IP.";
  }
  return activeBans.items
    .map((ban) => [
      `ID ${ban.id}`,
      ban.scenario,
      ban.origin && `origin ${ban.origin}`,
      ban.createdAt && `since ${formatBanSinceExact(ban.createdAt)} (${ban.createdAt})`,
      ban.duration && `remaining ${formatBanRemaining(ban.duration)} (${ban.duration})`,
      ban.until && `until ${ban.until}`
    ].filter(Boolean).join(" · "))
    .join("\n");
}

function parseDurationSeconds(value) {
  const text = String(value || "");
  if (!text) {
    return NaN;
  }

  let seconds = 0;
  const regex = /(\d+)\s*(d|h|m|s)/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const amount = Number(match[1]);
    if (match[2] === "d") {
      seconds += amount * 86400;
    } else if (match[2] === "h") {
      seconds += amount * 3600;
    } else if (match[2] === "m") {
      seconds += amount * 60;
    } else {
      seconds += amount;
    }
  }
  return seconds || NaN;
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function IpLookupBlock({ ip }) {
  const [reputation, setReputation] = useState(null);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const abuseIpDbUrl = `https://www.abuseipdb.com/check/${encodeURIComponent(ip)}`;
  const shodanUrl = `https://www.shodan.io/host/${encodeURIComponent(ip)}`;

  const loadStats = useCallback(async () => {
    try {
      const response = await fetch("/api/reputation/stats");
      if (response.ok) {
        setStats(await response.json());
      }
    } catch {
      setStats(null);
    }
  }, []);

  const loadReputation = useCallback(async (options = {}) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (options.refresh) {
        params.set("refresh", "1");
      }
      const suffix = params.toString() ? `?${params}` : "";
      const response = await fetch(`/api/reputation/ip/${encodeURIComponent(ip)}${suffix}`);
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }
      setReputation(payload);
      setStats(payload.stats || null);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [ip]);

  useEffect(() => {
    setReputation(null);
    setError("");
    loadStats();
  }, [ip, loadStats]);

  return (
    <div className="lookupBlock">
      <div className="lookupHeader">
        <div>
          <h4><ShieldAlert size={15} /> IP lookup</h4>
          <p>External reputation checks only run when selected.</p>
        </div>
        {stats && <span>{stats.networkRequests} CTI request{stats.networkRequests === 1 ? "" : "s"} this month</span>}
      </div>
      <div className="lookupActions">
        <button type="button" onClick={() => loadReputation()} disabled={loading}>
          <ShieldAlert size={14} className={loading ? "spin" : ""} /> CrowdSec CTI
        </button>
        <a href={abuseIpDbUrl} target="_blank" rel="noreferrer">
          <ShieldAlert size={14} /> AbuseIPDB
        </a>
        <a href={shodanUrl} target="_blank" rel="noreferrer">
          <Crosshair size={14} /> Shodan.io
        </a>
      </div>
      {stats && (
        <p className="lookupStats">
          Cache hits {stats.cacheHits} · cached IPs {stats.cachedIps} · cache {stats.cacheHours}h
        </p>
      )}
      {(reputation || error) && (
        <CtiReputationBlock
          reputation={reputation}
          warning={error}
          onRefresh={() => loadReputation({ refresh: true })}
          loading={loading}
        />
      )}
    </div>
  );
}

function CtiReputationBlock({ reputation, warning, onRefresh, loading }) {
  if (!reputation && !warning) {
    return null;
  }

  const status = reputation?.status || "error";
  const statusLabel = {
    false_positive: "false positive",
    malicious: "malicious",
    suspicious: "suspicious",
    unknown: "unknown",
    not_configured: "not configured",
    error: "error"
  }[status] || status;

  return (
    <div className={`ctiBlock cti-${status}`}>
      <div className="ctiHeader">
        <div>
          <h4><ShieldAlert size={15} /> CrowdSec CTI reputation</h4>
          <p>{warning || reputation?.summary || "No CrowdSec CTI data available."}</p>
        </div>
        <span>{statusLabel}</span>
      </div>

      {warning ? (
        <div className="warning">cti: {warning}</div>
      ) : (
        <>
          <div className="ctiGrid">
            <div>
              <span>Maliciousness</span>
              <strong>{formatCtiScore(reputation.maliciousness, "percent")}</strong>
            </div>
            <div>
              <span>Background noise</span>
              <strong>{formatCtiScore(reputation.backgroundNoise, "ten")}</strong>
            </div>
            <div>
              <span>Cache</span>
              <strong title={reputation.cachedAt}>
                {reputation.cached ? `cached ${formatRelativeTime(reputation.cachedAt)}` : "fresh"}
              </strong>
            </div>
          </div>

          {reputation.behaviors?.length > 0 && (
            <div className="ctiTags" aria-label="CrowdSec CTI behaviors">
              {reputation.behaviors.map((behavior) => <span key={behavior}>{behavior}</span>)}
            </div>
          )}

          {reputation.configured ? (
            <div className="ctiActions">
              <a href={reputation.webUrl} target="_blank" rel="noreferrer">Open CrowdSec CTI</a>
              <button type="button" onClick={onRefresh} disabled={loading} title={`Refresh CTI, cache is ${reputation.cacheHours}h`}>
                <RefreshCcw size={14} className={loading ? "spin" : ""} /> Refresh CTI
              </button>
            </div>
          ) : (
            <p className="ctiHint">Set CTI_API_KEY to enable on-demand reputation checks. Results are cached for {reputation.cacheHours}h.</p>
          )}
        </>
      )}
    </div>
  );
}

function WorldMap({ attacks, home, showPaths = true, initialLoading = false, expanded = false, onExpand, onSelectPoint }) {
  const projection = useMemo(() => geoEqualEarth().fitSize([1120, 590], { type: "Sphere" }), []);
  const path = useMemo(() => geoPath(projection), [projection]);
  const homePoint = projection([(home || DEFAULT_HOME).longitude, (home || DEFAULT_HOME).latitude]);
  const mapAttacks = useMemo(() => compactMapAttacks(attacks), [attacks]);
  const plotted = mapAttacks.slice(0, MAX_MAP_POINTS)
    .map((attack) => {
      const point = projection([attack.longitude, attack.latitude]);
      return point && homePoint ? { ...attack, x: point[0], y: point[1], hx: homePoint[0], hy: homePoint[1] } : null;
    })
    .filter(Boolean);
  const activePaths = (showPaths ? plotted.slice(0, MAX_SIGNAL_PATHS) : []).map((attack) => ({
    ...attack,
    arcPath: createArcPath(attack)
  }));

  return (
    <div className={`mapWrap ${expanded ? "mapWrapExpanded" : ""}`} onClick={!expanded ? onExpand : undefined} role={!expanded ? "button" : undefined} tabIndex={!expanded ? 0 : undefined} onKeyDown={(event) => !expanded && (event.key === "Enter" || event.key === " ") && onExpand?.()}>
      {!expanded && <button type="button" className="mapExpandButton" title="Expand live map" aria-label="Expand live map" onClick={(event) => { event.stopPropagation(); onExpand?.(); }}><Maximize2 size={16} /></button>}
      {initialLoading && (
        <div className="mapLoadingStatus" role="status" aria-live="polite">
          <span className="mapLoadingSpinner" aria-hidden="true">
            {Array.from({ length: 8 }, (_, index) => <i key={index} style={{ "--dot": index }} />)}
          </span>
          <span>Loading live data…</span>
        </div>
      )}
      <svg viewBox="0 0 1120 590" role="img" aria-label="World map of CrowdSec alerts">
        <defs>
          <radialGradient id="pulse" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffcf6e" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#ff4d6d" stopOpacity="0.05" />
          </radialGradient>
        </defs>
        <path className="sphere" d={path({ type: "Sphere" })} />
        {countries.map((country, index) => (
          <path key={`${country.id || "country"}-${index}`} className="country" d={path(country)} />
        ))}
        {activePaths.map((attack) => (
          <path
            className={`arc ${getAgeClass(attack.createdAt)}`}
            key={`${attack.id}-arc`}
            d={attack.arcPath}
          />
        ))}
        {activePaths.map((attack, index) => (
          <circle className={`signalRunner ${getAgeClass(attack.createdAt)}`} r={Math.min(4.5, 2.4 + attack.count / 7)} key={`${attack.id}-runner`}>
            <animateMotion
              dur={`${getSignalDuration(attack.count, index)}s`}
              begin={`${(index % 7) * -0.55}s`}
              repeatCount="indefinite"
              path={attack.arcPath}
            />
          </circle>
        ))}
        <circle className="homeRing" cx={homePoint[0]} cy={homePoint[1]} r="11" />
        <circle className="homeDot" cx={homePoint[0]} cy={homePoint[1]} r="4" />
        {plotted.map((attack) => {
          const radii = getAttackMarkerRadii(attack.count);
          return (
          <g className={`attackPoint ${getAgeClass(attack.createdAt)} ${expanded ? "interactive" : ""}`} key={attack.id} role={expanded ? "button" : undefined} tabIndex={expanded ? 0 : undefined} onClick={expanded ? (event) => { event.stopPropagation(); onSelectPoint?.(attack); } : undefined} onKeyDown={expanded ? (event) => (event.key === "Enter" || event.key === " ") && onSelectPoint?.(attack) : undefined}>
            <circle cx={attack.x} cy={attack.y} r={radii.glow} fill="url(#pulse)" />
            <circle cx={attack.x} cy={attack.y} r={radii.core} />
            <title>{`${attack.country} ${attack.sourceCount} source${attack.sourceCount === 1 ? "" : "s"} ${attack.scenario}`}</title>
          </g>
          );
        })}
      </svg>
    </div>
  );
}

function ExpandedMapModal({ attacks, home, error, selectedGroup, onSelectGroup, onClose, onInspect, onInvestigate }) {
  useEffect(() => {
    const closeOnEscape = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);
  const sources = selectedGroup ? groupEventSources(selectedGroup.attacks || []) : [];
  return (
    <div className="expandedMapBackdrop" role="presentation">
      <section className="expandedMapModal" role="dialog" aria-modal="true" aria-label="Expanded live attack map">
        <header><div><span>Live map investigation</span><h2>Attack sources</h2><p>Click a source point to inspect its IPs, ASNs and scenarios.</p></div><button type="button" onClick={onClose} aria-label="Close expanded map"><X size={20} /></button></header>
        <div className="expandedMapBody">
          <div className="expandedMapCanvas"><WorldMap attacks={attacks} home={home} expanded showPaths onSelectPoint={onSelectGroup} /></div>
          <div className="expandedMapInsights">
            <ActivityTrend attacks={attacks} onSelectBucket={(bucket) => onInspect({ title: `Attack activity · ${bucket.label}`, subtitle: `${bucket.count} attempts in this time segment`, attacks: bucket.attacks })} />
            <Timeline attacks={attacks} error={error} onSelectGroup={(group) => onInspect({ title: `Timeline · ${group.ip}`, subtitle: `${group.totalCount} attempts around ${formatTime(group.createdAt)}`, attacks: group.attacks })} />
          </div>
          {selectedGroup && <aside className="mapSourcePanel"><header><div><span>{selectedGroup.country || "Unknown"}</span><h3>{selectedGroup.sourceCount} source{selectedGroup.sourceCount === 1 ? "" : "s"}</h3><p>{selectedGroup.count} attempts · {readableScenario(selectedGroup.scenario)}</p></div><button type="button" onClick={() => onSelectGroup(null)} aria-label="Close source details"><X size={16} /></button></header><div className="mapSourceList">{sources.map((source) => <article key={source.ip}><div><strong>{source.ip}</strong><span>{source.asn || "ASN / provider unavailable"}</span><small>{source.scenarios.join(" · ")}</small></div><button type="button" onClick={() => onInvestigate(source.ip)}>Investigate IP <ArrowUpRight size={14} /></button></article>)}</div></aside>}
        </div>
      </section>
    </div>
  );
}

function getAgeClass(createdAt) {
  const ageMinutes = (Date.now() - new Date(createdAt).getTime()) / 60000;

  if (!Number.isFinite(ageMinutes)) {
    return "ageOld";
  }
  if (ageMinutes <= 15) {
    return "ageHot";
  }
  if (ageMinutes <= 60) {
    return "ageWarm";
  }
  return "ageOld";
}

function getSignalDuration(count, index) {
  const weightedCount = Math.max(1, Number(count || 1));
  const baseDuration = 8.2 - Math.min(4.2, Math.log2(weightedCount + 1) * 0.9);
  return Math.max(3.2, baseDuration + (index % 4) * 0.25).toFixed(2);
}

function getAttackMarkerRadii(count) {
  const frequency = Math.log2(Math.max(1, Number(count || 1)) + 1);
  return {
    glow: Math.min(15, 4.5 + frequency * 1.4),
    core: Math.min(6, 2 + frequency * 0.55)
  };
}

function compactMapAttacks(attacks) {
  const groups = new Map();

  for (const attack of attacks) {
    if (attack.latitude === null || attack.latitude === undefined || attack.longitude === null || attack.longitude === undefined) {
      continue;
    }
    const latitude = Number(attack.latitude);
    const longitude = Number(attack.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      continue;
    }

    const key = [
      attack.country || "??",
      latitude.toFixed(1),
      longitude.toFixed(1),
      attack.scenario || "unknown"
    ].join("|");
    const existing = groups.get(key);

    if (existing) {
      existing.count += Number(attack.count || 1);
      existing.attacks.push(attack);
      if (attack.ip) existing.sourceIps.add(attack.ip);
      existing.sourceCount = existing.sourceIps.size;
      if (new Date(attack.createdAt) > new Date(existing.createdAt)) {
        existing.createdAt = attack.createdAt;
      }
      continue;
    }

    groups.set(key, {
      ...attack,
      id: `map-${key}`,
      latitude,
      longitude,
      count: Number(attack.count || 1),
      sourceCount: attack.ip ? 1 : 0,
      sourceIps: new Set(attack.ip ? [attack.ip] : []),
      attacks: [attack]
    });
  }

  return [...groups.values()].map((group) => {
    const result = { ...group };
    delete result.sourceIps;
    return result;
  }).sort((a, b) => {
    if (b.count !== a.count) {
      return b.count - a.count;
    }
    return new Date(b.createdAt) - new Date(a.createdAt);
  });
}

function createArcPath(attack) {
  const lift = Math.max(48, Math.min(128, Math.abs(attack.x - attack.hx) * 0.12));
  return `M${attack.x},${attack.y} Q${(attack.x + attack.hx) / 2},${Math.min(attack.y, attack.hy) - lift} ${attack.hx},${attack.hy}`;
}

function AgeLegend() {
  return (
    <div className="ageLegend" aria-label="Attack age legend">
      <span><i className="ageDot ageHot" /> &lt; 15m</span>
      <span><i className="ageDot ageWarm" /> &lt; 1h</span>
      <span><i className="ageDot ageOld" /> &gt; 1h</span>
    </div>
  );
}

function Timeline({ attacks, error, onSelectGroup }) {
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
              {attack.country} · {attack.totalCount} alert{attack.totalCount === 1 ? "" : "s"} · {attack.scenario}
            </p>
          </article>
        ))}
      </footer>
      {(canExpand || canCollapse) && (
        <div className="timelineControls" aria-label="Timeline rows">
          <button
            type="button"
            onClick={() => setVisibleRows((rows) => Math.min(MAX_TIMELINE_ROWS, rows + 1))}
            disabled={!canExpand}
            title="Show more timeline rows"
            aria-label="Show more timeline rows"
          >
            <ChevronUp size={16} />
          </button>
          <button
            type="button"
            onClick={() => setVisibleRows((rows) => Math.max(1, rows - 1))}
            disabled={!canCollapse}
            title="Show fewer timeline rows"
            aria-label="Show fewer timeline rows"
          >
            <ChevronDown size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

function buildRankings(attacks, activeBans) {
  return {
    countries: groupCounts(attacks, "country"),
    ips: groupCounts(attacks, "ip"),
    scenarios: groupCounts(attacks, "scenario"),
    bans: activeBans.map((ban) => ({
      label: ban.ip,
      count: 1,
      meta: ban.duration || "active",
      detail: [ban.country, ban.scenario].filter(Boolean).join(" · ")
    }))
  };
}

function groupCounts(items, field) {
  const counts = new Map();
  for (const item of items) {
    const key = item[field] || "unknown";
    counts.set(key, (counts.get(key) || 0) + Number(item.count || 1));
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => {
      if (b.count !== a.count) {
        return b.count - a.count;
      }
      return a.label.localeCompare(b.label);
    });
}

function compactTimelineAttacks(attacks) {
  const groups = new Map();

  for (const attack of attacks) {
    const minute = getMinuteKey(attack.createdAt);
    const ip = attack.ip || "unknown";
    const key = `${ip}|${minute}`;
    const count = Number(attack.count || 1);
    const existing = groups.get(key);

    if (existing) {
      existing.totalCount += count;
      existing.attacks.push(attack);
      existing.scenarioCounts.set(attack.scenario, (existing.scenarioCounts.get(attack.scenario) || 0) + count);
      if (new Date(attack.createdAt) > new Date(existing.createdAt)) {
        existing.createdAt = attack.createdAt;
        existing.country = attack.country || existing.country;
      }
      existing.scenario = getTopScenario(existing.scenarioCounts);
      continue;
    }

    groups.set(key, {
      ...attack,
      id: `timeline-${key}`,
      ip,
      totalCount: count,
      attacks: [attack],
      scenarioCounts: new Map([[attack.scenario, count]])
    });
  }

  return [...groups.values()]
    .map(({ scenarioCounts, ...attack }) => ({
      ...attack,
      scenario: getTopScenario(scenarioCounts)
    }))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, MAX_TIMELINE_COLUMNS * MAX_TIMELINE_ROWS);
}

function getMinuteKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "unknown";
  }
  date.setSeconds(0, 0);
  return date.toISOString();
}

function getTopScenario(counts) {
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || "unknown";
}

function readStoredRankMode(storageKey, fallback) {
  try {
    const stored = window.localStorage.getItem(`${RANK_MODE_STORAGE_PREFIX}:${storageKey}`);
    return RANK_MODES.some(([value]) => value === stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

function readStoredTimelineRows() {
  try {
    const stored = Number(window.localStorage.getItem(TIMELINE_ROWS_STORAGE_KEY));
    return Number.isInteger(stored) ? Math.max(1, Math.min(MAX_TIMELINE_ROWS, stored)) : 1;
  } catch {
    return 1;
  }
}

function readStoredRefreshSeconds() {
  try {
    const stored = Number(window.localStorage.getItem(REFRESH_STORAGE_KEY));
    return REFRESH_OPTIONS.some(([value]) => value === stored) ? stored : 30;
  } catch {
    return 30;
  }
}

function readStoredTheme() {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function formatTime(value) {
  if (!value) {
    return "...";
  }
  return new Intl.DateTimeFormat("de-CH", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(new Date(value));
}

function formatRefreshInterval(seconds) {
  if (seconds < 60) {
    return `${seconds}s`;
  }
  return `${seconds / 60}min`;
}

function getHistoryGroupLabel(groupBy) {
  return HISTORY_GROUP_OPTIONS.find(([value]) => value === groupBy)?.[1] || "Group";
}

function formatRelativeTime(value) {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) {
    return "...";
  }

  const diffMinutes = Math.max(0, Math.round((Date.now() - timestamp) / 60000));
  if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 48) {
    return `${diffHours}h ago`;
  }
  return `${Math.round(diffHours / 24)}d ago`;
}

function formatCtiScore(value, scale) {
  if (value === null || value === undefined || value === "") {
    return "n/a";
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return "n/a";
  }
  if (scale === "percent") {
    return `${Math.round(number * 100)}%`;
  }
  return `${number}/10`;
}

function isIpv4(value) {
  const parts = String(value || "").split(".");
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

createRoot(document.getElementById("root")).render(<App />);
