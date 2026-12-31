import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { APP_VERSION, DEFAULT_HOME, EMPTY_RANK_ITEMS, HIDE_INTERNAL_STORAGE_KEY, HONEYPOT_MODE_STORAGE_KEY, HOME_STORAGE_KEY, REFRESH_STORAGE_KEY, THEME_STORAGE_KEY } from "./lib/constants.js";
import { Sidebar } from "./components/Sidebar.jsx";
import { AGE_STORAGE_KEY, readStoredAge } from "./lib/ageFilter.js";
import { LiveFilterBar } from "./components/LiveFilterBar.jsx";
import { ActivityTrend } from "./components/ActivityTrend.jsx";
import { activeBansKnown, buildFilterOptions, filterAttacks } from "./lib/events.js";
import { applyHoneypotMode, honeypotHiddenInList, honeypotHiddenOnMap, isHoneypotAlert, withoutHoneypotAlerts } from "./lib/honeypotMode.js";
import { EventTable } from "./components/EventTable.jsx";
import { EventCollectionDrawer, EventDetailDrawer } from "./components/EventDrawers.jsx";
import { MetricDrilldownModal } from "./components/Metrics.jsx";
import { DataSourceBanner, Toolbar } from "./components/Toolbar.jsx";
import { applyDemoState } from "./lib/demoState.js";
import { readStoredHideInternal, readStoredHoneypotMode, readStoredHome, readStoredRefreshSeconds, readStoredTheme, withoutInternalAlerts } from "./lib/storage.js";
import { HiddenMenuModal } from "./components/HiddenMenuModal.jsx";
import { ProtectionView } from "./views/ProtectionView.jsx";
import { BouncerBanner } from "./components/BouncerStatus.jsx";
import { useBouncers } from "./lib/useBouncers.js";
import { WhitelistsView } from "./views/WhitelistsView.jsx";
import { DecisionsView } from "./views/DecisionsView.jsx";
import { HistoryView } from "./views/HistoryView.jsx";
import { HoneypotView } from "./views/HoneypotView.jsx";
import { IpDetailModal } from "./components/IpDetailModal.jsx";
import { LazyModal } from "./components/ModalBoundary.jsx";
import { MapPlaceholder } from "./map/MapPlaceholder.jsx";
import { AgeLegend } from "./components/AgeLegend.jsx";
import { loadAuthStatus } from "./lib/authStatus.js";
import { connectionSummary, requestTiming, saveLoadTiming } from "./lib/loadTimings.js";
import { t } from "./i18n/index.js";

// Heavy or rarely opened parts load on demand: the world map (d3 + country shapes),
// the settings modal (also draws the map) and the changelog (bundled CHANGELOG.md).
const WorldMap = lazy(() => import("./map/WorldMap.jsx").then((module) => ({ default: module.WorldMap })));
const ExpandedMapModal = lazy(() => import("./map/WorldMap.jsx").then((module) => ({ default: module.ExpandedMapModal })));
const loadSettingsModal = () => import("./components/SettingsModal.jsx");
const loadChangelogModal = () => import("./components/ChangelogModal.jsx");
const SettingsModal = lazy(() => loadSettingsModal().then((module) => ({ default: module.SettingsModal })));
const ChangelogModal = lazy(() => loadChangelogModal().then((module) => ({ default: module.ChangelogModal })));

export function App() {
  // Fetch the modal chunks once the page is idle so the first open is not a cold load.
  useEffect(() => {
    const preload = () => { loadSettingsModal().catch(() => {}); loadChangelogModal().catch(() => {}); };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(preload, { timeout: 5000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(preload, 2000);
    return () => window.clearTimeout(id);
  }, []);
  const [source, setSource] = useState("auto");
  const [refreshSeconds, setRefreshSeconds] = useState(readStoredRefreshSeconds);
  const [theme, setTheme] = useState(readStoredTheme);
  const [view, setView] = useState("live");
  const [hiddenMenuOpen, setHiddenMenuOpen] = useState(false);
  // Return from single sign-on: /?sso=<result>. A failure opens Settings so the reason is visible.
  const [ssoResult] = useState(() => {
    const result = new URLSearchParams(window.location.search).get("sso") || "";
    if (result) window.history.replaceState(null, "", window.location.pathname + window.location.hash);
    return result;
  });
  const [settingsOpen, setSettingsOpen] = useState(() => Boolean(ssoResult) && ssoResult !== "ok");
  const [settingsTab, setSettingsTab] = useState("settings");
  const [changelogOpen, setChangelogOpen] = useState(false);
  // Phones: the sidebar is a drawer. Opening adds a history entry so the Android back gesture closes it.
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const openSidebar = useCallback(() => {
    window.history.pushState({ csmSidebar: true }, "");
    setSidebarOpen(true);
  }, []);
  const closeSidebar = useCallback(() => {
    if (window.history.state?.csmSidebar) window.history.back();
    else setSidebarOpen(false);
  }, []);
  useEffect(() => {
    const onPop = () => setSidebarOpen(false);
    const onKey = (event) => { if (event.key === "Escape") setSidebarOpen(false); };
    // Widening the window past the phone layout shows the fixed sidebar: drop the open drawer state.
    const mq = window.matchMedia("(max-width: 620px)");
    const onWide = () => { if (!mq.matches) setSidebarOpen(false); };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    mq.addEventListener("change", onWide);
    return () => { window.removeEventListener("popstate", onPop); window.removeEventListener("keydown", onKey); mq.removeEventListener("change", onWide); };
  }, []);
  const [rawUpdateStatus, setUpdateStatus] = useState(null);
  const [updateRunning, setUpdateRunning] = useState(false);
  const [updateError, setUpdateError] = useState("");
  // While "Update now" runs, every update badge shows a spinner instead of the arrow.
  // A failed update must not go unnoticed when its dialog was closed: show the dialog with the error.
  useEffect(() => { if (updateError) setChangelogOpen(true); }, [updateError]);
  const updateStatus = useMemo(() => (updateRunning && rawUpdateStatus ? { ...rawUpdateStatus, updating: true } : rawUpdateStatus), [rawUpdateStatus, updateRunning]);
  // The server also reports a running update (after a reload or on another device): keep watching until the new version answers.
  const updateInProgress = Boolean(updateStatus?.updating);
  const runningFromVersion = rawUpdateStatus?.currentVersion;
  useEffect(() => {
    if (!updateInProgress) return undefined;
    const timer = window.setInterval(async () => {
      try {
        const payload = await (await fetch("/api/system/update-status")).json();
        if (payload.currentVersion && payload.currentVersion !== runningFromVersion) window.location.reload();
        else setUpdateStatus(payload);
      } catch {
        // The app is unreachable while its container is replaced.
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [updateInProgress, runningFromVersion]);
  const [updateChecking, setUpdateChecking] = useState(false);
  const bouncers = useBouncers();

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

  // Notification messages link to /#/ban/<ip>: open the details of that IP, then drop the hash.
  useEffect(() => {
    function openIpFromHash() {
      const match = /^#\/ban\/([^/?#]+)$/.exec(window.location.hash);
      if (!match) return;
      let ip = "";
      try { ip = decodeURIComponent(match[1]); } catch { return; }
      if (/^[0-9a-fA-F:.]{2,45}$/.test(ip)) setSelectedIp(ip);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    openIpFromHash();
    window.addEventListener("hashchange", openIpFromHash);
    return () => window.removeEventListener("hashchange", openIpFromHash);
  }, []);

  // While the image of a new release is still being built, look again every minute; otherwise every 10 minutes
  // and when the tab comes back, so a page left open shows a newer release too (the server caches its answer for an hour).
  const updatePending = updateStatus?.state === "update_pending";
  useEffect(() => {
    const refresh = () => {
      fetch("/api/system/update-status")
        .then((response) => (response.ok ? response.json() : null))
        .then((payload) => { if (payload) setUpdateStatus(payload); })
        .catch(() => {});
    };
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    const timer = window.setInterval(refresh, updatePending ? 60 * 1000 : 10 * 60 * 1000);
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [updatePending]);
  const [hideInternal, setHideInternal] = useState(readStoredHideInternal);
  const [honeypotMode, setHoneypotMode] = useState(readStoredHoneypotMode);
  const [homeOverride, setHomeOverride] = useState(readStoredHome);
  const [rawData, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [metricMode, setMetricMode] = useState("");
  const [selectedIp, setSelectedIp] = useState("");
  // The decision row the IP was opened from (Decisions view): blocklist bans have no alert to look up.
  const [selectedRow, setSelectedRow] = useState(null);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [eventDrilldown, setEventDrilldown] = useState(null);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [viewRefreshSignals, setViewRefreshSignals] = useState({ protection: 0, decisions: 0, whitelists: 0, honeypot: 0 });
  const [selectedMapGroup, setSelectedMapGroup] = useState(null);
  const [filters, setFilters] = useState({ query: "", country: "all", scenario: "all", origin: "all", ...readStoredAge() });
  const requestControllerRef = useRef(null);
  const hasDataRef = useRef(false);

  const loadData = useCallback(async () => {
    requestControllerRef.current?.abort();
    const controller = new AbortController();
    requestControllerRef.current = controller;
    setLoading(true);
    setError("");
    const attacksUrl = (extra) => `/api/attacks?source=${encodeURIComponent(source)}${extra}`;
    const fetchAttacks = async (extra = "") => {
      const response = await fetch(attacksUrl(extra), { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return response.json();
    };
    // The first load after opening the page is timed (see Settings > Diagnostics, "This device").
    const timing = hasDataRef.current ? null : { at: new Date().toISOString(), version: APP_VERSION, connection: connectionSummary(), startMs: Math.round(performance.now()) };
    try {
      // First load: show the alerts CrowdSec detected itself at once (the honeypot is most of the list), the full list follows right after.
      if (!hasDataRef.current) {
        try {
          const first = await fetchAttacks("&origin=crowdsec");
          setData(first);
          hasDataRef.current = true;
          if (timing) timing.first = { ...requestTiming(attacksUrl("&origin=crowdsec")), shownMs: Math.round(performance.now()), steps: first.timings };
        } catch (recentError) {
          if (recentError.name === "AbortError") throw recentError;
        }
      }
      const full = await fetchAttacks();
      setData(full);
      hasDataRef.current = true;
      if (timing) {
        timing.full = { ...requestTiming(attacksUrl("")), shownMs: Math.round(performance.now()), steps: full.timings };
        saveLoadTiming(timing);
      }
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
    try { window.localStorage.setItem(AGE_STORAGE_KEY, JSON.stringify({ age: filters.age, hours: filters.hours })); } catch { /* storage unavailable */ }
  }, [filters.age, filters.hours]);

  useEffect(() => {
    try { window.localStorage.setItem(HONEYPOT_MODE_STORAGE_KEY, honeypotMode); } catch { /* storage unavailable */ }
  }, [honeypotMode]);

  useEffect(() => {
    const interval = window.setInterval(loadData, refreshSeconds * 1000);
    return () => window.clearInterval(interval);
  }, [refreshSeconds, loadData]);

  const [auth, setAuth] = useState(null);
  const refreshAuth = useCallback(() => { loadAuthStatus().then(setAuth).catch(() => {}); }, []);
  useEffect(() => {
    refreshAuth();
    window.addEventListener("csm-auth-changed", refreshAuth);
    return () => window.removeEventListener("csm-auth-changed", refreshAuth);
  }, [refreshAuth]);
  // Viewers (see Settings > Users) cannot ban or change allowlists, so those buttons are hidden for them.
  const canOperate = auth ? auth.canOperate : true;
  const data = useMemo(() => {
    const base = applyDemoState(hideInternal ? withoutInternalAlerts(rawData) : rawData);
    return base && !canOperate ? { ...base, actionsEnabled: false } : base;
  }, [rawData, hideInternal, canOperate]);
  const attacks = data?.alerts || EMPTY_RANK_ITEMS;
  const totals = data?.totals || {};
  const filterOptions = useMemo(() => buildFilterOptions(attacks), [attacks]);
  const matchingAttacks = useMemo(() => filterAttacks(attacks, filters), [attacks, filters]);
  const { listAttacks: filteredAttacks, mapAttacks: filteredMapAttacks } = useMemo(() => applyHoneypotMode(matchingAttacks, honeypotMode), [matchingAttacks, honeypotMode]);
  const sidebarData = useMemo(() => (honeypotHiddenInList(honeypotMode) ? withoutHoneypotAlerts(data) : data), [data, honeypotMode]);
  const hasHoneypot = useMemo(() => attacks.some(isHoneypotAlert), [attacks]);

  useEffect(() => {
    if (selectedEvent && !filteredAttacks.includes(selectedEvent)) setSelectedEvent(null);
  }, [filteredAttacks, selectedEvent]);

  const refreshCurrentView = useCallback(() => {
    if (view === "protection" || view === "decisions" || view === "whitelists" || view === "honeypot") {
      setViewRefreshSignals((current) => ({ ...current, [view]: current[view] + 1 }));
      return;
    }
    loadData();
  }, [loadData, view]);

  return (
    <main className={`appShell theme${theme === "light" ? "Light" : "Dark"}`}>
      <Sidebar data={sidebarData} totals={sidebarData?.totals || totals} attacks={filteredAttacks} open={sidebarOpen} onClose={closeSidebar} onOpenMetric={(mode) => { closeSidebar(); setMetricMode(mode); }} onOpenSettings={() => { closeSidebar(); setSettingsTab("settings"); setSettingsOpen(true); }} onOpenDiagnostics={() => { closeSidebar(); setSettingsTab("diagnostics"); setSettingsOpen(true); }} onOpenChangelog={() => { closeSidebar(); setChangelogOpen(true); }} updateStatus={updateStatus} bouncers={bouncers} />
      {sidebarOpen && <div className="sidebarBackdrop" onClick={closeSidebar} aria-hidden="true" />}
      <section className={`mapStage mapStage--${view}`}>
        <Toolbar
          // Until the first answer arrives the tab stays, so it does not blink away and back.
          showHoneypotTab={!data || Boolean(data.honeypotLogs) || hasHoneypot || view === "honeypot"}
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
          onOpenSidebar={openSidebar}
          onOpenSettings={() => setSettingsOpen(true)}
          updateStatus={updateStatus}
          onOpenChangelog={() => setChangelogOpen(true)}
        />
        {view === "live" ? (
          <>
            <DataSourceBanner error={error} sourceError={data?.sourceError} sampleFallback={data?.sampleFallback} warning={data?.warning} source={data?.source} />
            <BouncerBanner bouncers={bouncers} />
            <LiveFilterBar filters={filters} setFilters={setFilters} options={filterOptions} resultCount={filteredAttacks.length} totalCount={attacks.length} honeypotMode={honeypotMode} setHoneypotMode={setHoneypotMode} showHoneypot={hasHoneypot || honeypotMode !== "show"} />
            <div className="liveMapStack">
              <Suspense fallback={<MapPlaceholder />}><WorldMap attacks={filteredMapAttacks} home={homeOverride || data?.home} initialLoading={loading && !data} onExpand={() => { setSelectedMapGroup(null); setMapExpanded(true); }} /></Suspense>
              <ActivityTrend attacks={filteredAttacks} onSelectBucket={(bucket) => setEventDrilldown({ title: t("Attack activity · {label}", { label: bucket.label }), subtitle: t("{count} attempts in this time segment", { count: bucket.count }), attacks: bucket.attacks })} />
              <AgeLegend showHoneypot={hasHoneypot && !honeypotHiddenOnMap(honeypotMode)} />
            </div>
            <EventTable attacks={filteredAttacks} activeBans={data?.activeBans || []} bansKnown={activeBansKnown(data)} endedBans={data?.endedBans} selectedEvent={selectedEvent} onSelectEvent={setSelectedEvent} />
            {selectedEvent && <EventDetailDrawer event={selectedEvent} activeBans={data?.activeBans || []} bansKnown={activeBansKnown(data)} endedBans={data?.endedBans} actions={data?.actionsEnabled ? { allowlist: Boolean(data.allowlistEnabled), demo: Boolean(data.demoMode), onDone: loadData } : null} onClose={() => setSelectedEvent(null)} onInvestigate={(ip) => { setSelectedEvent(null); setSelectedIp(ip); }} />}
            {eventDrilldown && <EventCollectionDrawer detail={eventDrilldown} activeBans={data?.activeBans || []} onClose={() => setEventDrilldown(null)} onInvestigate={(ip) => { setEventDrilldown(null); setSelectedIp(ip); }} />}
            {mapExpanded && <Suspense fallback={null}><ExpandedMapModal attacks={filteredMapAttacks} home={homeOverride || data?.home} error={error || data?.warning} selectedGroup={selectedMapGroup} onSelectGroup={setSelectedMapGroup} onClose={() => { setMapExpanded(false); setSelectedMapGroup(null); }} onInspect={(detail) => { setMapExpanded(false); setSelectedMapGroup(null); setEventDrilldown(detail); }} onInvestigate={(ip) => { setMapExpanded(false); setSelectedMapGroup(null); setSelectedIp(ip); }} /></Suspense>}
          </>
        ) : view === "history" ? (
          <HistoryView canBan={Boolean(data?.actionsEnabled && data?.allowlistEnabled)} />
        ) : view === "protection" ? (
          <ProtectionView refreshSignal={viewRefreshSignals.protection} onSelectIp={setSelectedIp} hideInternal={hideInternal} />
        ) : view === "honeypot" ? (
          <HoneypotView refreshSignal={viewRefreshSignals.honeypot} onSelectIp={setSelectedIp} />
        ) : view === "whitelists" ? (
          <WhitelistsView canOperate={canOperate} onSelectIp={setSelectedIp} refreshSeconds={refreshSeconds} refreshSignal={viewRefreshSignals.whitelists} />
        ) : (
          <DecisionsView canBan={Boolean(data?.actionsEnabled && data?.allowlistEnabled)} demoMode={Boolean(data?.demoMode)} onSelectIp={(ip, row) => { setSelectedRow(row ? { ip, row } : null); setSelectedIp(ip); }} refreshSeconds={refreshSeconds} refreshSignal={viewRefreshSignals.decisions} />
        )}
        {settingsOpen && <LazyModal onClose={() => setSettingsOpen(false)}><SettingsModal ssoResult={ssoResult} auth={auth} onAuthChanged={refreshAuth} initialTab={settingsTab} updateStatus={updateStatus} updateChecking={updateChecking} onCheckUpdate={checkForUpdate} onOpenChangelog={() => { setSettingsOpen(false); setChangelogOpen(true); }} hideInternal={hideInternal} setHideInternal={setHideInternal} home={homeOverride || data?.home || DEFAULT_HOME} homeIsCustom={Boolean(homeOverride)} onServerHomeSaved={() => { setHomeOverride(null); loadData(); }} onClose={() => setSettingsOpen(false)} /></LazyModal>}
        {changelogOpen && <LazyModal onClose={() => setChangelogOpen(false)}><ChangelogModal updateStatus={updateStatus} updateChecking={updateChecking} onCheckUpdate={checkForUpdate} onUpdateRunning={(running) => { setUpdateRunning(running); if (running) setUpdateError(""); }} updateError={updateError} onUpdateFailed={setUpdateError} onClose={() => setChangelogOpen(false)} /></LazyModal>}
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
      {selectedIp && <IpDetailModal ip={selectedIp} days={7} ban={(selectedRow?.ip === selectedIp ? selectedRow.row : null) || (data?.activeBans || []).find((item) => (item.ip || item.value) === selectedIp) || null} actions={data?.actionsEnabled ? { allowlist: Boolean(data.allowlistEnabled), demo: Boolean(data.demoMode), onDone: loadData } : null} onClose={() => setSelectedIp("")} />}
    </main>
  );
}
