import { useCallback, useEffect, useState } from "react";
import { Crosshair, RefreshCcw, ShieldAlert } from "lucide-react";
import { formatCtiScore, formatRelativeTime } from "../lib/format.js";
import { t, tp } from "../i18n/index.js";

export function IpLookupBlock({ ip }) {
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
          <h4><ShieldAlert size={15} /> {t("IP lookup")}</h4>
          <p>{t("External reputation checks only run when selected.")}</p>
        </div>
        {stats && <span>{tp("{count} CTI request this month", "{count} CTI requests this month", stats.networkRequests)}</span>}
      </div>
      <div className="lookupActions">
        <button type="button" onClick={() => loadReputation()} disabled={loading}>
          <ShieldAlert size={14} className={loading ? "spin" : ""} /> {t("CrowdSec CTI")}</button>
        <a href={abuseIpDbUrl} target="_blank" rel="noreferrer">
          <ShieldAlert size={14} /> {t("AbuseIPDB")}</a>
        <a href={shodanUrl} target="_blank" rel="noreferrer">
          <Crosshair size={14} /> {t("Shodan.io")}</a>
      </div>
      {stats && (
        <p className="lookupStats">{t("Cache hits {hits} · cached IPs {ips} · cache {hours}h", { hits: stats.cacheHits, ips: stats.cachedIps, hours: stats.cacheHours })}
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
    false_positive: t("false positive"),
    malicious: t("malicious"),
    suspicious: t("suspicious"),
    unknown: t("unknown"),
    not_configured: t("not configured"),
    error: t("error")
  }[status] || status;

  return (
    <div className={`ctiBlock cti-${status}`}>
      <div className="ctiHeader">
        <div>
          <h4><ShieldAlert size={15} /> {t("CrowdSec CTI reputation")}</h4>
          <p>{warning || reputation?.summary || t("No CrowdSec CTI data available.")}</p>
        </div>
        <span>{statusLabel}</span>
      </div>

      {warning ? (
        <div className="warning">{t("cti: {warning}", { warning })}</div>
      ) : (
        <>
          <div className="ctiGrid">
            <div>
              <span>{t("Maliciousness")}</span>
              <strong>{formatCtiScore(reputation.maliciousness, "percent")}</strong>
            </div>
            <div>
              <span>{t("Background noise")}</span>
              <strong>{formatCtiScore(reputation.backgroundNoise, "ten")}</strong>
            </div>
            <div>
              <span>{t("Cache")}</span>
              <strong title={reputation.cachedAt}>
                {reputation.cached ? t("cached {value}", { value: formatRelativeTime(reputation.cachedAt) }) : "fresh"}
              </strong>
            </div>
          </div>

          {reputation.behaviors?.length > 0 && (
            <div className="ctiTags" aria-label={t("CrowdSec CTI behaviors")}>
              {reputation.behaviors.map((behavior) => <span key={behavior}>{behavior}</span>)}
            </div>
          )}

          {reputation.configured ? (
            <div className="ctiActions">
              <a href={reputation.webUrl} target="_blank" rel="noreferrer">{t("Open CrowdSec CTI")}</a>
              <button type="button" onClick={onRefresh} disabled={loading} title={t("Refresh CTI, cache is {cacheHours}h", { cacheHours: reputation.cacheHours })}>
                <RefreshCcw size={14} className={loading ? "spin" : ""} /> {t("Refresh CTI")}</button>
            </div>
          ) : (
            <p className="ctiHint">{t("Set CTI_API_KEY to enable on-demand reputation checks. Results are cached for {hours}h.", { hours: reputation.cacheHours })}</p>
          )}
        </>
      )}
    </div>
  );
}
