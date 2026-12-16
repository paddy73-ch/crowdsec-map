import { useMemo } from "react";
import { Activity, AlertTriangle, ArrowUpCircle, Globe2, Settings, ShieldAlert, UserRoundSearch } from "lucide-react";
import { APP_VERSION } from "../lib/constants.js";
import { buildAnomaly, buildRankings } from "../lib/events.js";
import { Metric, Panel } from "./Metrics.jsx";
import { UpdateCheckButton } from "./UpdateCheckButton.jsx";

export function Sidebar({ data, totals, attacks, onOpenMetric, onOpenSettings, onOpenChangelog, updateStatus, updateChecking, onCheckUpdate }) {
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
