import { useCallback, useEffect, useState } from "react";
import { Activity, BarChart3, Copy, RefreshCcw, Search, Timer, X } from "lucide-react";
import { Metric } from "./Metrics.jsx";
import { InvestigationLogModal } from "./InvestigationLogModal.jsx";
import { clampLineLimit } from "../lib/investigation.js";
import { buildActiveBanTitle, formatBanRemaining, formatBanSince, formatRelativeTime } from "../lib/format.js";
import { IpLookupBlock } from "./IpLookup.jsx";

export function IpDetailModal({ ip, days, onClose }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [commandCopied, setCommandCopied] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ days: String(days) });
      const response = await fetch(`/api/history/ip/${encodeURIComponent(ip)}?${params}`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      setDetail(await response.json());
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [days, ip]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const copyRaw = async () => {
    try {
      await navigator.clipboard.writeText(detail?.cscli || "");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(detail?.cscliCommand || "");
      setCommandCopied(true);
      window.setTimeout(() => setCommandCopied(false), 1400);
    } catch {
      setCommandCopied(false);
    }
  };

  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="ipModal" role="dialog" aria-modal="true" aria-labelledby="ip-detail-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div>
            <h3 id="ip-detail-title">{ip}</h3>
            <p>{days}d history window · CrowdSec raw details</p>
          </div>
          <button type="button" onClick={onClose} title="Close" aria-label="Close">
            <X size={18} />
          </button>
        </header>

        {error && <div className="warning">{error}</div>}
        {loading && <div className="modalLoading">Loading IP details...</div>}
        {!loading && detail && (
          <>
            <div className="ipSummaryGrid">
              <Metric icon={<Activity />} label="Log Events" value={detail.alerts || 0} />
              <Metric icon={<BarChart3 />} label="Recorded Alerts" value={detail.events || 0} />
              <Metric icon={<Timer />} label="Days seen" value={`${detail.daysSeen || 0}/${detail.days}`} />
            </div>

            <div className="ipMetaGrid">
              <div>
                <span>ASN</span>
                <strong title={detail.topAsName}>{detail.topAsName}</strong>
              </div>
              <div>
                <span>Top scenario</span>
                <strong title={detail.topScenario}>{detail.topScenario}</strong>
              </div>
              <div>
                <span>Country</span>
                <strong>{detail.topCountry}</strong>
              </div>
              <div>
                <span>Last seen</span>
                <strong title={detail.lastSeen}>{formatRelativeTime(detail.lastSeen)}</strong>
              </div>
            </div>

            <IpLookupBlock ip={ip} />

            <InvestigationBlock ip={ip} days={days} />

            <div className="recentEvents">
              <h4>Recent alerts</h4>
              {detail.recentEvents.length === 0 ? (
                <p>No alerts in the selected history window.</p>
              ) : (
                <div className="eventList">
                  {detail.recentEvents.slice(0, 10).map((event) => (
                    <div className="eventRow" key={`${event.seenAt}-${event.scenario}-${event.count}`}>
                      <time>{formatRelativeTime(event.seenAt)}</time>
                      <strong>{event.count}</strong>
                      <span title={event.scenario}>{event.scenario}</span>
                      <em>{event.country}</em>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rawBlock">
              <div className="rawHeader">
                <div>
                  <h4>cscli raw details</h4>
                  <p>{detail.note}</p>
                </div>
                <div className="rawActions">
                  <button type="button" onClick={loadDetail} disabled={loading} title="Refresh IP details">
                    <RefreshCcw size={15} className={loading ? "spin" : ""} />
                  </button>
                  <button type="button" onClick={copyRaw} disabled={!detail.cscli} title="Copy raw output">
                    <Copy size={15} /> {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
              {detail.cscliWarning && <div className="warning">cscli: {detail.cscliWarning}</div>}
              <div className="rawCommand">
                <code>{detail.cscliCommand || "cscli command unavailable"}</code>
                <button type="button" onClick={copyCommand} disabled={!detail.cscliCommand} title="Copy cscli command">
                  <Copy size={14} /> {commandCopied ? "Copied" : "Copy command"}
                </button>
              </div>
              <pre>{detail.cscli || "No cscli output for this IP."}</pre>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function InvestigationBlock({ ip, days }) {
  const [investigation, setInvestigation] = useState(null);
  const [selectedSource, setSelectedSource] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lineLimit, setLineLimit] = useState(50);

  const loadInvestigation = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        days: String(days),
        maxLines: String(clampLineLimit(lineLimit))
      });
      const response = await fetch(`/api/investigation/ip/${encodeURIComponent(ip)}?${params}`);
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }
      setInvestigation(payload);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [days, ip, lineLimit]);

  useEffect(() => {
    setInvestigation(null);
    setError("");
  }, [days, ip]);

  return (
    <div className="investigationBlock">
      <div className="investigationHeader">
        <div>
          <h4><Search size={15} /> Investigation</h4>
          <p>Checks configured host logs for this IP in the selected {days}d window.</p>
        </div>
        <div className="investigationRunControls">
          <label>
            <span>Lines</span>
            <input
              type="number"
              min="1"
              max="200"
              step="1"
              value={lineLimit}
              onChange={(event) => setLineLimit(event.target.value)}
              onBlur={() => setLineLimit(clampLineLimit(lineLimit))}
              aria-label="Investigation sample lines"
            />
          </label>
          <button type="button" onClick={loadInvestigation} disabled={loading}>
            <RefreshCcw size={14} className={loading ? "spin" : ""} /> Run
          </button>
        </div>
      </div>

      {error && <div className="warning">investigation: {error}</div>}
      {!investigation && !error && (
        <p className="investigationHint">Inspired by csfind: compare CrowdSec context with Zoraxy, Authelia, Proxmox, or other mounted logs.</p>
      )}
      {investigation && (
        <>
          {investigation.warning && <div className="warning">investigation: {investigation.warning}</div>}
          <div className="investigationGrid">
            <div>
              <span>Hits</span>
              <strong>{investigation.totalHits}</strong>
            </div>
            <div>
              <span>'403 (Forbidden)'</span>
              <strong>{investigation.totalForbidden}</strong>
            </div>
            <div title={buildActiveBanTitle(investigation.activeBans)}>
              <span>Active Bans</span>
              <strong>{investigation.activeBans?.count || 0}</strong>
            </div>
            <div title={buildActiveBanTitle(investigation.activeBans)}>
              <span>Ban since</span>
              <strong>{formatBanSince(investigation.activeBans?.since)}</strong>
            </div>
            <div title={buildActiveBanTitle(investigation.activeBans)}>
              <span>Remaining</span>
              <strong>{formatBanRemaining(investigation.activeBans?.remaining)}</strong>
            </div>
            <div>
              <span>Files</span>
              <strong>{investigation.scannedFiles}/{investigation.availableFiles}</strong>
            </div>
          </div>

          {investigation.sources.length > 0 && (
            <div className="investigationSources">
              {investigation.sources.map((source) => (
                <details key={source.path} open={source.hits > 0}>
                  <summary>
                    <strong title={source.path}>{source.name}</strong>
                    <span>
                      {source.hits > 0 && (
                        <button type="button" onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setSelectedSource(source);
                        }}>
                          <Search size={14} /> Deep investigation
                        </button>
                      )}
                      {source.hits} hits · {source.forbidden} '403 (Forbidden)'
                    </span>
                  </summary>
                  {source.error && <div className="warning">{source.error}</div>}
                  {source.sampledLines.length > 0 ? (
                    <pre>{source.sampledLines.join("\n")}</pre>
                  ) : (
                    <p>No matching sample lines in this window.</p>
                  )}
                </details>
              ))}
            </div>
          )}
        </>
      )}
      {selectedSource && (
        <InvestigationLogModal
          activeBans={investigation?.activeBans}
          days={days}
          ip={ip}
          sources={investigation?.sources || []}
          source={selectedSource}
          onSelectSource={setSelectedSource}
          onClose={() => setSelectedSource(null)}
        />
      )}
    </div>
  );
}
