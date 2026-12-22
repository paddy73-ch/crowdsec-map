import { useCallback, useEffect, useState } from "react";
import { Activity, Globe2, Network, RefreshCcw, Users } from "lucide-react";
import { Metric } from "./Metrics.jsx";
import { formatRelativeTime } from "../lib/format.js";
import { t } from "../i18n/index.js";

const BUCKET_STORAGE_KEY = "crowdsec-map.trendBucket";

function readBucket() {
  try {
    return window.localStorage.getItem(BUCKET_STORAGE_KEY) === "week" ? "week" : "day";
  } catch {
    return "day";
  }
}

function changeLabel(current, previous) {
  if (!previous) return current ? t("no earlier data") : "";
  const percent = Math.round(((current - previous) / previous) * 100);
  return t("{value}% vs. previous period", { value: `${percent > 0 ? "+" : ""}${percent}` });
}

export function HistoryTrends({ days }) {
  const [bucket, setBucket] = useState(readBucket);
  const [trends, setTrends] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/history/trends?${new URLSearchParams({ days: String(days), bucket })}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setTrends(await response.json());
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [days, bucket]);

  useEffect(() => {
    load();
  }, [load]);

  const changeBucket = (value) => {
    setBucket(value);
    try {
      window.localStorage.setItem(BUCKET_STORAGE_KEY, value);
    } catch {
      /* storage may be blocked */
    }
  };

  const buckets = trends?.buckets || [];
  const max = Math.max(1, ...buckets.map((item) => item.alerts));
  const totals = trends?.totals;

  return (
    <div className="trendsPanel">
      <div className="trendsToolbar">
        <div className="segmented" role="group" aria-label={t("Trend interval")}>
          {[["day", t("Per day")], ["week", t("Per week")]].map(([value, label]) => (
            <button type="button" key={value} className={bucket === value ? "active" : ""} onClick={() => changeBucket(value)}>{label}</button>
          ))}
        </div>
        <button type="button" className="historyRefresh" onClick={load} disabled={loading} title={t("Refresh trends")}>
          <RefreshCcw size={16} className={loading ? "spin" : ""} />
        </button>
      </div>

      {error && <div className="warning">{error}</div>}

      {trends && (
        <>
          <div className="historySummary">
            <Metric icon={<Activity />} label={t("Log events ({days}d)", { days: trends.days })} value={totals.alerts} />
            <Metric icon={<Users />} label={t("Distinct IPs")} value={totals.ips} />
            <Metric icon={<Activity />} label={t("Change")} value={changeLabel(totals.alerts, totals.previousAlerts) || "-"} />
          </div>

          <section className="trendsChart" aria-label={t("Log events over time")}>
            {totals.alerts === 0 ? (
              <div className="historyEmpty"><strong>{t("No history yet")}</strong><span>{t("History starts filling when live data is refreshed.")}</span></div>
            ) : (
              <div className="trendsBars">
                {buckets.map((item) => {
                  const label = bucket === "week" ? t("Week of {start}", { start: item.start }) : item.start;
                  const tooltip = t("{label} · {alerts} log events · {ips} IPs", { label, alerts: item.alerts, ips: item.ips });
                  return (
                    <div className="trendsBar" key={item.start} title={tooltip} aria-label={tooltip}>
                      <i style={{ height: `${item.alerts ? Math.max(4, (item.alerts / max) * 100) : 0}%` }} />
                    </div>
                  );
                })}
              </div>
            )}
            {buckets.length > 0 && (
              <div className="trendsAxis"><span>{buckets[0].start}</span><span>{buckets[buckets.length - 1].start}</span></div>
            )}
          </section>

          <p className="historySourceNote">
            {trends.comparable
              ? t("New = first seen in the last {days} days. History is kept for {retentionDays} days, so older sightings count as known only within that range.", { days: trends.days, retentionDays: trends.retentionDays })
              : t("Recording started {value}, which is shorter than {days} days. Items below are new since the first recorded day.", { value: formatRelativeTime(trends.recordedSince), days: trends.days })}
          </p>

          <div className="trendsLists">
            <NewList icon={<Globe2 size={16} />} title={t("New countries")} items={trends.newCountries} />
            <NewList icon={<Network size={16} />} title={t("New ASNs")} items={trends.newAsns} />
          </div>
        </>
      )}
    </div>
  );
}

function NewList({ icon, title, items }) {
  return (
    <section className="trendsList">
      <h4>{icon}{title}<em>{items.length}</em></h4>
      {items.length === 0 ? (
        <p>{t("Nothing new in this period.")}</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.label}>
              <strong title={item.label}>{item.label}</strong>
              <span>{t("{alerts} log events · {ips} IPs", { alerts: item.alerts, ips: item.ips })}</span>
              <small title={item.firstSeen}>{formatRelativeTime(item.firstSeen)}</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
