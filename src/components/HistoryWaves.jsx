import { useCallback, useEffect, useState } from "react";
import { RefreshCcw } from "lucide-react";
import { formatRelativeTime } from "../lib/format.js";
import { t } from "../i18n/index.js";

export function HistoryWaves({ days }) {
  const [waves, setWaves] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/history/waves?${new URLSearchParams({ days: String(days) })}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setWaves(await response.json());
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  const items = waves?.items || [];

  return (
    <div className="trendsPanel">
      <div className="trendsToolbar">
        <p className="historySourceNote">
          {t("One provider, one scenario, at least {minIps} different IPs, no pause longer than 6 hours. Computed from the recorded history.", { minIps: waves?.minIps || 5 })}
        </p>
        <button type="button" className="historyRefresh" onClick={load} disabled={loading} title={t("Refresh waves")}>
          <RefreshCcw size={16} className={loading ? "spin" : ""} />
        </button>
      </div>
      {error && <div className="warning">{error}</div>}
      {waves && items.length === 0 && (
        <div className="historyEmpty"><strong>{t("No attack waves")}</strong><span>{t("No provider sent many different IPs with the same scenario in this period.")}</span></div>
      )}
      {items.length > 0 && (
        <div className="historyTableWrap">
          <table className="historyTable">
            <thead>
              <tr>
                <th>{t("Provider")}</th>
                <th>{t("Scenario")}</th>
                <th>IPs</th>
                <th>{t("Log events")}</th>
                <th>{t("Country")}</th>
                <th>{t("First seen")}</th>
                <th>{t("Last seen")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={`${item.asNumber}-${item.scenario}-${item.firstSeen}`} title={t("e.g. {examples}", { examples: item.examples.join(", ") })}>
                  <td><strong title={item.provider}>{item.provider}</strong>{item.active && <em className="waveActive"> {t("active")}</em>}</td>
                  <td>{item.scenario}</td>
                  <td>{item.ips}</td>
                  <td>{item.alerts}</td>
                  <td>{item.topCountry}</td>
                  <td title={item.firstSeen}>{formatRelativeTime(item.firstSeen)}</td>
                  <td title={item.lastSeen}>{formatRelativeTime(item.lastSeen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
