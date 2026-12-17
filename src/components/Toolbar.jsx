import { useEffect, useRef, useState } from "react";
import { ArrowUpCircle, BarChart3, Map as MapIcon, Moon, RefreshCcw, Settings, ShieldAlert, ShieldCheck, Sun, Timer } from "lucide-react";
import { APP_VERSION, REFRESH_OPTIONS } from "../lib/constants.js";
import { UpdateCheckButton } from "./UpdateCheckButton.jsx";
import { formatRefreshInterval, formatTime } from "../lib/format.js";

const SOURCE_OPTIONS = [
  ["auto", "Auto"],
  ["lapi-alerts", "LAPI alerts · detections"],
  ["cscli", "cscli · fallback"],
  ["sample", "Sample"]
];

// Makes a failing data source impossible to miss: a red banner for real errors
// and an amber one when the app silently switched to sample data.
export function DataSourceBanner({ error, sourceError, sampleFallback, warning, source }) {
  if (error) return <div className="dataBanner dataBannerError" role="alert"><strong>Could not load data.</strong> {error}</div>;
  if (sourceError) return <div className="dataBanner dataBannerError" role="alert"><strong>Data source "{source}" is not working, no live data is shown.</strong> {sourceError}</div>;
  if (sampleFallback) return <div className="dataBanner dataBannerWarn" role="alert"><strong>Showing sample data, not live attacks.</strong> {warning}</div>;
  return null;
}

export function Toolbar({ view, setView, theme, setTheme, source, setSource, refreshSeconds, setRefreshSeconds, data, loading, onRefresh, onOpenHiddenMenu, onOpenSettings, onOpenChangelog, updateStatus, updateChecking, onCheckUpdate }) {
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
      <div className="toolbarTitleBlock">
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
