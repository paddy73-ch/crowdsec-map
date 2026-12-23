import { useMemo, useRef } from "react";
import { Activity, AlertTriangle, Globe2, Settings, ShieldAlert, UserRoundSearch } from "lucide-react";
import { APP_VERSION } from "../lib/constants.js";
import { buildAnomaly, buildRankings } from "../lib/events.js";
import { BouncerCard } from "./BouncerStatus.jsx";
import { Metric, Panel } from "./Metrics.jsx";
import { UpdateBadge } from "./UpdateBadge.jsx";
import { t } from "../i18n/index.js";

export function Sidebar({ data, totals, attacks, open = false, onClose, onOpenMetric, onOpenSettings, onOpenDiagnostics, onOpenChangelog, updateStatus, bouncers }) {
  const rankings = useMemo(() => buildRankings(data?.alerts || [], data?.activeBans || []), [data?.alerts, data?.activeBans]);
  const uniqueAttackers = useMemo(() => new Set((data?.alerts || []).map((item) => item.ip).filter(Boolean)).size, [data?.alerts]);
  const anomaly = useMemo(() => buildAnomaly(attacks), [attacks]);

  // Phones: the sidebar is a drawer, a swipe to the left closes it.
  const touchStart = useRef(null);
  const onTouchStart = (event) => { const touch = event.touches[0]; touchStart.current = { x: touch.clientX, y: touch.clientY }; };
  const onTouchEnd = (event) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || !open || !onClose) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    if (dx < -60 && Math.abs(dx) > Math.abs(touch.clientY - start.y) * 2) onClose();
  };

  return (
    <aside className={`sidebar${open ? " sidebarOpen" : ""}`} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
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
