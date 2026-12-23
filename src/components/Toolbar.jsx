import { useEffect, useRef, useState } from "react";
import { BarChart3, Map as MapIcon, Moon, PanelLeft, RefreshCcw, Settings, ShieldAlert, ShieldCheck, Sun, Timer, Bug } from "lucide-react";
import { APP_VERSION, REFRESH_OPTIONS } from "../lib/constants.js";
import { formatRefreshInterval, formatTime } from "../lib/format.js";
import { UpdateBadge } from "./UpdateBadge.jsx";
import { t } from "../i18n/index.js";

const SOURCE_OPTIONS = [
  ["auto", t("Auto")],
  ["lapi-alerts", t("LAPI alerts · detections")],
  ["cscli", t("cscli · fallback")],
  ["sample", t("Sample")]
];

// Makes a failing data source impossible to miss: a red banner for real errors
// and an amber one when the app silently switched to sample data.
export function DataSourceBanner({ error, sourceError, sampleFallback, warning, source }) {
  if (error) return <div className="dataBanner dataBannerError" role="alert"><strong>{t("Could not load data.")}</strong> {error}</div>;
  if (sourceError) return <div className="dataBanner dataBannerError" role="alert"><strong>{t("Data source \"{source}\" is not working, no live data is shown.", { source })}</strong> {sourceError}</div>;
  if (sampleFallback) return <div className="dataBanner dataBannerWarn" role="alert"><strong>{t("Showing sample data, not live attacks.")}</strong> {warning}</div>;
  return null;
}

export function Toolbar({ view, setView, theme, setTheme, source, setSource, refreshSeconds, setRefreshSeconds, data, loading, onRefresh, onOpenHiddenMenu, onOpenSidebar, onOpenSettings, onOpenChangelog, updateStatus, showHoneypotTab = true }) {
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

  // Phones: a swipe to the right on the title line opens the sidebar (the map and tables keep their own swipes).
  const swipeStart = useRef(null);
  const onTitleTouchStart = (event) => { const touch = event.touches[0]; swipeStart.current = { x: touch.clientX, y: touch.clientY }; };
  const onTitleTouchEnd = (event) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || !onOpenSidebar || !window.matchMedia("(max-width: 620px)").matches) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    if (dx > 60 && Math.abs(dx) > Math.abs(touch.clientY - start.y) * 2) onOpenSidebar();
  };

  const title = view === "live" ? (data?.demoMode ? t("Demo snapshot") : t("Live attacks")) : view === "history" ? t("History") : view === "protection" ? t("Protection") : view === "whitelists" ? t("Whitelists") : view === "honeypot" ? t("Honeypot") : t("Block decisions");
  const subtitle = view === "live" ? `${data?.demoMode ? t("Sanitized snapshot updated") : t("Last update")} ${formatTime(data?.generatedAt)}` : view === "history" ? t("Repeated sources {value}", { value: formatTime(data?.generatedAt) }) : view === "protection" ? t("Proxy access logs · no Grafana or Prometheus required") : view === "whitelists" ? t("CrowdSec allowlists · IPs that are never banned") : view === "honeypot" ? t("Attacker passwords, commands and sessions") : t("Enforcement data · not detected attacks");
  return (
    <header className={`toolbar ${view === "live" ? "toolbarLive" : "toolbarHistory"}`}>
      <button type="button" className="sidebarToggle" onClick={onOpenSidebar} title={t("Show sidebar")} aria-label={t("Show sidebar")}>
        <PanelLeft size={17} />
      </button>
      <div className="toolbarTitleBlock">
        <div className="titleLine" onTouchStart={onTitleTouchStart} onTouchEnd={onTitleTouchEnd}>
          <h2>{title}</h2>
          {data?.publicTargetIp && <span title={t("Public target IP: {source}", { source: data.publicTargetIpSource || "unknown" })}>{data.publicTargetIp}</span>}
        </div>
        <p>{subtitle}</p>
        <div className="toolbarVersionRow">
          <button type="button" className="versionLink toolbarVersion" onClick={onOpenChangelog} title={t("Show changelog")}>{APP_VERSION}</button>
          <UpdateBadge updateStatus={updateStatus} onClick={onOpenChangelog} size={16} />
        </div>
      </div>
      <div className="toolbarControls">
        {(view === "live" || view === "history") && <div className="toolbarStatus">
          {!data?.demoMode && <>
          <div className="toolbarMenuWrap">
            <span>{t("Source")}</span>
            <button
              type="button"
              className="toolbarMenuTrigger sourceTrigger"
              onClick={() => {
                setSourceOpen((value) => !value);
                setIntervalOpen(false);
              }}
              aria-expanded={sourceOpen}
              aria-haspopup="menu"
              title={t("Data source")}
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
            <span>{t("Interval")}</span>
            <button
              type="button"
              className="toolbarMenuTrigger intervalTrigger"
              onClick={() => {
                setIntervalOpen((value) => !value);
                setSourceOpen(false);
              }}
              aria-expanded={intervalOpen}
              aria-haspopup="menu"
              title={t("Refresh interval")}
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
        <div className="viewSwitch" role="group" aria-label={t("Dashboard view")}>
          <button
            type="button"
            className={view === "live" ? "active" : ""}
            onClick={() => setView("live")}
            title={t("Live map")}
          >
            <MapIcon size={15} /> {t("Live")}</button>
          <button
            type="button"
            className={view === "history" ? "active" : ""}
            onClick={() => setView("history")}
            title={t("History analysis")}
          >
            <BarChart3 size={15} /> {t("History")}</button>
          <button
            type="button"
            className={view === "protection" ? "active" : ""}
            onClick={() => setView("protection")}
            title={t("Protection statistics from access logs")}
          >
            <ShieldCheck size={15} /> {t("Protection")}</button>
          <button
            type="button"
            className={view === "decisions" ? "active" : ""}
            onClick={() => setView("decisions")}
            title={t("Block decisions")}
          >
            <ShieldAlert size={15} /> {t("Decisions")}</button>
          {showHoneypotTab && <button
            type="button"
            className={view === "honeypot" ? "active" : ""}
            onClick={() => setView("honeypot")}
            title={t("Honeypot sessions")}
          >
            <Bug size={15} /> {t("Honeypot")}</button>}
          <button
            type="button"
            className={view === "whitelists" ? "active" : ""}
            onClick={() => setView("whitelists")}
            title={t("Allowlisted IPs")}
          >
            <ShieldCheck size={15} /> {t("Whitelists")}</button>
        </div>
        <button type="button" className="refreshButton" onClick={onRefresh} disabled={loading && (view === "live" || view === "history")} title={t("Refresh")} aria-label={t("Refresh")}>
          <RefreshCcw size={17} className={loading ? "spin" : ""} />
        </button>
        <button type="button" className="settingsToggle" onClick={onOpenSettings} title={t("Settings")} aria-label={t("Settings")}>
          <Settings size={17} />
        </button>
        <button
          type="button"
          className="themeToggle"
          onClick={() => setTheme((value) => value === "dark" ? "light" : "dark")}
          title={theme === "dark" ? t("Switch to light mode") : t("Switch to dark mode")}
          aria-label={theme === "dark" ? t("Switch to light mode") : t("Switch to dark mode")}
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
          title={t("π - Ctrl+Shift click or touch and hold for 3 seconds")}
          aria-label={t("Hidden menu")}
        >
          π
        </button>
      )}
    </header>
  );
}
