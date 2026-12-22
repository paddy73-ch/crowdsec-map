import { useMemo } from "react";
import { Activity, AlertTriangle, Globe2, Settings, ShieldAlert, UserRoundSearch } from "lucide-react";
import { APP_VERSION } from "../lib/constants.js";
import { buildAnomaly, buildRankings } from "../lib/events.js";
import { BouncerCard } from "./BouncerStatus.jsx";
import { Metric, Panel } from "./Metrics.jsx";
import { UpdateBadge } from "./UpdateBadge.jsx";
import { t } from "../i18n/index.js";

export function Sidebar({ data, totals, attacks, onOpenMetric, onOpenSettings, onOpenDiagnostics, onOpenChangelog, updateStatus, bouncers }) {
  const rankings = useMemo(() => buildRankings(data?.alerts || [], data?.activeBans || []), [data?.alerts, data?.activeBans]);
  const uniqueAttackers = useMemo(() => new Set((data?.alerts || []).map((item) => item.ip).filter(Boolean)).size, [data?.alerts]);
  const anomaly = useMemo(() => buildAnomaly(attacks), [attacks]);

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brandMark"><ShieldAlert size={22} /></span>
        <div>
          <h1>{t("CrowdSec Map")}</h1>
          <p>{t("Live attacks")} <button type="button" className="versionLink" onClick={onOpenChangelog} title={t("Show changelog")}>{APP_VERSION}</button><UpdateBadge updateStatus={updateStatus} onClick={onOpenChangelog} size={14} /></p>
        </div>
        <button type="button" className="sidebarSettings" onClick={onOpenSettings} title={t("Settings")} aria-label={t("Settings")}><Settings size={16} /></button>
      </div>

      <div className="metricGrid">
        <Metric icon={<Activity />} label={t("Current Alerts")} value={totals.alerts || 0} onClick={() => onOpenMetric("alerts")} />
        <Metric icon={<UserRoundSearch />} label={t("Unique Attackers")} value={uniqueAttackers} onClick={() => onOpenMetric("alerts")} />
        <Metric icon={<Globe2 />} label={t("Countries")} value={totals.countries || 0} onClick={() => onOpenMetric("countries")} />
        <Metric icon={<ShieldAlert />} label={t("Active Bans")} value={totals.activeBans || 0} onClick={() => onOpenMetric("bans")} />
      </div>

      <Panel rankings={rankings} initialMode="countries" storageKey="top" />
      <Panel rankings={rankings} initialMode="ips" storageKey="bottom" wide />

      <div className="anomalyCard">
        <AlertTriangle size={17} />
        <div><strong>{anomaly ? t("Activity concentration") : t("No anomaly detected")}</strong><p>{anomaly || t("Attack distribution is currently stable.")}</p></div>
      </div>

      <BouncerCard bouncers={bouncers} onOpenDiagnostics={onOpenDiagnostics} />
    </aside>
  );
}
