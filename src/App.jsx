import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_HOME, EMPTY_RANK_ITEMS, HIDE_INTERNAL_STORAGE_KEY, HOME_STORAGE_KEY, REFRESH_STORAGE_KEY, THEME_STORAGE_KEY } from "./lib/constants.js";
import { Sidebar } from "./components/Sidebar.jsx";
import { LiveFilterBar } from "./components/LiveFilterBar.jsx";
import { ActivityTrend } from "./components/ActivityTrend.jsx";
import { activeBansKnown, buildFilterOptions, filterAttacks } from "./lib/events.js";
import { EventTable } from "./components/EventTable.jsx";
import { EventCollectionDrawer, EventDetailDrawer } from "./components/EventDrawers.jsx";
import { MetricDrilldownModal } from "./components/Metrics.jsx";
import { DataSourceBanner, Toolbar } from "./components/Toolbar.jsx";
import { MobileTabBar } from "./components/MobileTabBar.jsx";
import { readStoredHideInternal, readStoredHome, readStoredRefreshSeconds, readStoredTheme, withoutInternalAlerts } from "./lib/storage.js";
import { HiddenMenuModal } from "./components/HiddenMenuModal.jsx";
import { ProtectionView } from "./views/ProtectionView.jsx";
import { WhitelistsView } from "./views/WhitelistsView.jsx";
import { DecisionsView } from "./views/DecisionsView.jsx";
import { HistoryView } from "./views/HistoryView.jsx";
import { IpDetailModal } from "./components/IpDetailModal.jsx";
import { MapPlaceholder } from "./map/MapPlaceholder.jsx";
import { AgeLegend } from "./components/AgeLegend.jsx";

// Heavy or rarely opened parts load on demand: the world map (d3 + country shapes),
// the settings modal (also draws the map) and the changelog (bundled CHANGELOG.md).
const WorldMap = lazy(() => import("./map/WorldMap.jsx").then((module) => ({ default: module.WorldMap })));
const ExpandedMapModal = lazy(() => import("./map/WorldMap.jsx").then((module) => ({ default: module.ExpandedMapModal })));
const SettingsModal = lazy(() => import("./components/SettingsModal.jsx").then((module) => ({ default: module.SettingsModal })));
const ChangelogModal = lazy(() => import("./components/ChangelogModal.jsx").then((module) => ({ default: module.ChangelogModal })));

export function App() {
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
  const [filters, setFilters] = useState({ query: "", country: "all", scenario: "all", origin: "all", age: "all" });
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
              <Suspense fallback={<MapPlaceholder />}><WorldMap attacks={filteredAttacks} home={homeOverride || data?.home} initialLoading={loading && !data} onExpand={() => { setSelectedMapGroup(null); setMapExpanded(true); }} /></Suspense>
              <ActivityTrend attacks={filteredAttacks} onSelectBucket={(bucket) => setEventDrilldown({ title: `Attack activity · ${bucket.label}`, subtitle: `${bucket.count} attempts in this time segment`, attacks: bucket.attacks })} />
              <AgeLegend />
            </div>
            <EventTable attacks={filteredAttacks} activeBans={data?.activeBans || []} bansKnown={activeBansKnown(data)} endedBans={data?.endedBans} selectedEvent={selectedEvent} onSelectEvent={setSelectedEvent} />
            {selectedEvent && <EventDetailDrawer event={selectedEvent} activeBans={data?.activeBans || []} bansKnown={activeBansKnown(data)} endedBans={data?.endedBans} actions={data?.actionsEnabled ? { allowlist: Boolean(data.allowlistEnabled), onDone: loadData } : null} onClose={() => setSelectedEvent(null)} onInvestigate={(ip) => { setSelectedEvent(null); setSelectedIp(ip); }} />}
            {eventDrilldown && <EventCollectionDrawer detail={eventDrilldown} activeBans={data?.activeBans || []} onClose={() => setEventDrilldown(null)} onInvestigate={(ip) => { setEventDrilldown(null); setSelectedIp(ip); }} />}
            {mapExpanded && <Suspense fallback={null}><ExpandedMapModal attacks={filteredAttacks} home={homeOverride || data?.home} error={error || data?.warning} selectedGroup={selectedMapGroup} onSelectGroup={setSelectedMapGroup} onClose={() => { setMapExpanded(false); setSelectedMapGroup(null); }} onInspect={(detail) => { setMapExpanded(false); setSelectedMapGroup(null); setEventDrilldown(detail); }} onInvestigate={(ip) => { setMapExpanded(false); setSelectedMapGroup(null); setSelectedIp(ip); }} /></Suspense>}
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
        {settingsOpen && <Suspense fallback={null}><SettingsModal updateStatus={updateStatus} updateChecking={updateChecking} onCheckUpdate={checkForUpdate} onOpenChangelog={() => { setSettingsOpen(false); setChangelogOpen(true); }} hideInternal={hideInternal} setHideInternal={setHideInternal} home={homeOverride || data?.home || DEFAULT_HOME} homeIsCustom={Boolean(homeOverride)} onHomeChange={setHomeOverride} onClose={() => setSettingsOpen(false)} /></Suspense>}
        {changelogOpen && <Suspense fallback={null}><ChangelogModal updateStatus={updateStatus} onClose={() => setChangelogOpen(false)} /></Suspense>}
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
      <MobileTabBar view={view} setView={setView} />
    </main>
  );
}
