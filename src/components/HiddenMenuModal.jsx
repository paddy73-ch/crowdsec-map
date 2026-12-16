import { useCallback, useEffect, useState } from "react";
import { Activity, Copy, Crosshair, Timer, X } from "lucide-react";
import { Metric } from "./Metrics.jsx";
import { formatRelativeTime } from "../lib/format.js";

export function HiddenMenuModal({ onClose }) {
  const [summary, setSummary] = useState(null);
  const [lapiStatus, setLapiStatus] = useState(null);
  const [investigationSources, setInvestigationSources] = useState(null);
  const [updateStatus, setUpdateStatus] = useState(null);
  const [pathCopied, setPathCopied] = useState(false);
  const [error, setError] = useState("");

  const loadSummary = useCallback(async () => {
    setError("");
    try {
      const [summaryResponse, lapiResponse, investigationResponse, updateResponse] = await Promise.all([
        fetch("/api/access-log/summary?days=7"),
        fetch("/api/lapi/credentials/status"),
        fetch("/api/investigation/sources"),
        fetch("/api/system/update-status")
      ]);
      if (!summaryResponse.ok || !lapiResponse.ok || !investigationResponse.ok || !updateResponse.ok) {
        throw new Error(`HTTP ${!summaryResponse.ok ? summaryResponse.status : !lapiResponse.ok ? lapiResponse.status : !investigationResponse.ok ? investigationResponse.status : updateResponse.status}`);
      }
      const [summaryPayload, lapiPayload, investigationPayload, updatePayload] = await Promise.all([summaryResponse.json(), lapiResponse.json(), investigationResponse.json(), updateResponse.json()]);
      setSummary(summaryPayload);
      setLapiStatus(lapiPayload);
      setInvestigationSources(investigationPayload);
      setUpdateStatus(updatePayload);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const copyCredentialsPath = async () => {
    try {
      await navigator.clipboard.writeText(lapiStatus?.file || "");
      setPathCopied(true);
      window.setTimeout(() => setPathCopied(false), 1400);
    } catch {
      setPathCopied(false);
    }
  };

  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="hiddenMenuModal" role="dialog" aria-modal="true" aria-labelledby="hidden-menu-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div>
            <h3 id="hidden-menu-title">π</h3>
            <p>Demo visit log</p>
          </div>
          <button type="button" onClick={onClose} title="Close" aria-label="Close">
            <X size={18} />
          </button>
        </header>
        {error && <div className="warning">access-log: {error}</div>}
        {!error && !summary && <div className="modalLoading">Loading access log...</div>}
        {summary && (
          <div className="hiddenMenuContent">
            <div className="hiddenMenuStats">
              <Metric icon={<Activity />} label="24h visits" value={summary.visits24h || 0} />
              <Metric icon={<Crosshair />} label="Unique IPs" value={summary.uniqueIps || 0} />
              <Metric icon={<Timer />} label="Retention" value={`${summary.retentionDays}d`} />
            </div>
            {!summary.enabled && <div className="warning">Access log is disabled.</div>}
            <HiddenMenuList title="Top IPs" items={summary.topIps || []} />
            <HiddenMenuList title="Top countries" items={summary.topCountries || []} />
            <div className="hiddenRecent">
              <h4>Recent visits</h4>
              {(summary.recent || []).slice(0, 12).map((visit) => (
                <div className="hiddenRecentRow" key={`${visit.ts}-${visit.ip}-${visit.path}`}>
                  <time>{formatRelativeTime(visit.ts)}</time>
                  <strong title={visit.ip}>{visit.ip}</strong>
                  <span>{visit.country || "??"}</span>
                  <em title={visit.userAgent}>{visit.path}</em>
                </div>
              ))}
              {(summary.recent || []).length === 0 && <p>No visits logged yet.</p>}
            </div>
            {lapiStatus && <div className="hiddenRecent lapiCredentials">
              <h4>LAPI credentials</h4>
              <p>{lapiStatus.watcherConfigured ? "Watcher credentials configured" : "Watcher credentials not configured"} · {lapiStatus.decisionsConfigured ? "Decisions key configured" : "No Decisions key"}</p>
              <div className="lapiCredentialsPath">
                <code title={lapiStatus.file}>{lapiStatus.file}</code>
                <button type="button" onClick={copyCredentialsPath} title="Copy container path"><Copy size={14} /> {pathCopied ? "Copied" : "Copy path"}</button>
              </div>
              {lapiStatus.autoSetupEnabled && <p>Automatic setup runs on container start.</p>}
            </div>}
            {investigationSources && <div className="hiddenRecent investigationSources">
              <h4>Investigation log paths</h4>
              <p>{investigationSources.sources.length} readable source{investigationSources.sources.length === 1 ? "" : "s"} · Auto detect {investigationSources.autoDetectEnabled ? "enabled" : "disabled"}</p>
              {investigationSources.sources.map((source) => (
                <div className="investigationSourcePath" key={`${source.location}-${source.path}`}>
                  <span>{source.location}</span>
                  <code title={source.path}>{source.path}</code>
                </div>
              ))}
              {investigationSources.sources.length === 0 && <p>No readable log sources. Configured: {investigationSources.configuredPaths.join(", ") || "none"}</p>}
            </div>}
            {updateStatus && <div className="hiddenRecent updateStatus">
              <h4>Updates · GitHub releases</h4>
              <p className={`updateState ${updateStatus.state}`}>{updateStatus.state === "current" ? "Up to date" : updateStatus.state === "update_available" ? `Update available: v${updateStatus.latestVersion}` : updateStatus.state === "disabled" ? "Update check disabled (UPDATE_CHECK=false)" : "Check unavailable"}</p>
              {updateStatus.message && <p>{updateStatus.message}</p>}
              <p>Running: <code>v{updateStatus.currentVersion}</code>{updateStatus.latestVersion && <> · Latest: <a href={updateStatus.releaseUrl} target="_blank" rel="noreferrer"><code>v{updateStatus.latestVersion}</code></a></>}</p>
            </div>}
          </div>
        )}
      </section>
    </div>
  );
}

function HiddenMenuList({ title, items }) {
  return (
    <div className="hiddenMenuList">
      <h4>{title}</h4>
      {items.slice(0, 8).map((item) => (
        <div className="hiddenMenuListRow" key={item.label}>
          <span title={item.label}>{item.label}</span>
          <strong>{item.count}</strong>
        </div>
      ))}
      {items.length === 0 && <p>No data.</p>}
    </div>
  );
}
