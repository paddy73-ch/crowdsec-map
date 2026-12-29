import { useCallback, useEffect, useState } from "react";
import { OwnDeviceChip } from "../lib/ownDevices.jsx";
import { Activity, BarChart3, Copy, RefreshCcw, Search, Timer, X } from "lucide-react";
import { Metric } from "./Metrics.jsx";
import { InvestigationLogModal } from "./InvestigationLogModal.jsx";
import { clampLineLimit } from "../lib/investigation.js";
import { buildActiveBanTitle, formatBanRemaining, formatBanSince, formatRelativeTime } from "../lib/format.js";
import { IpLookupBlock } from "./IpLookup.jsx";
import { IpQuickActions } from "./IpQuickActions.jsx";
import { t } from "../i18n/index.js";
import { authedGet } from "../lib/actionFetch.js";
import { originLabel } from "./DiagnosticsSettings.jsx";

export function IpDetailModal({ ip, days, onClose, ban = null, actions = null }) {
  const banned = Boolean(ban);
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
            <h3 id="ip-detail-title">{ip} <OwnDeviceChip ip={ip} /></h3>
            <p>{t("{days}d history window · CrowdSec raw details", { days })}</p>
          </div>
          <button type="button" onClick={onClose} title={t("Close")} aria-label={t("Close")}>
            <X size={18} />
          </button>
        </header>

        {error && <div className="warning">{error}</div>}
        {loading && <div className="modalLoading">{t("Loading IP details...")}</div>}
        {!loading && detail && (
          <>
            {actions && <IpQuickActions ip={ip} banned={banned} actions={actions} />}

            <div className="ipSummaryGrid">
              <Metric icon={<Activity />} label={t("Log Events")} value={detail.alerts || 0} />
              <Metric icon={<BarChart3 />} label={t("Recorded Alerts")} value={detail.events || 0} />
              <Metric icon={<Timer />} label={t("Days seen")} value={`${detail.daysSeen || 0}/${detail.days}`} />
            </div>

            <div className="ipMetaGrid">
              <div>
                <span>{t("ASN")}</span>
                <strong title={detail.topAsName}>{detail.topAsName}</strong>
              </div>
              <div>
                <span>{t("Top scenario")}</span>
                <strong title={detail.topScenario}>{detail.topScenario}</strong>
              </div>
              <div>
                <span>{t("Country")}</span>
                <strong>{detail.topCountry}</strong>
              </div>
              <div>
                <span>{t("Last seen")}</span>
                <strong title={detail.lastSeen}>{formatRelativeTime(detail.lastSeen)}</strong>
              </div>
            </div>

            <IpLookupBlock ip={ip} />

            {blocklistOnly(ban) ? <BlocklistReasonBlock ban={ban} actions={actions} /> : <WhyBannedBlock ip={ip} actions={actions} banned={banned} />}

            <InvestigationBlock ip={ip} days={days} />

            <div className="recentEvents">
              <h4>{t("Recent alerts")}</h4>
              {detail.recentEvents.length === 0 ? (
                <p>{t("No alerts in the selected history window.")}</p>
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
                  <h4>{t("cscli raw details")}</h4>
                  <p>{detail.note}</p>
                </div>
                <div className="rawActions">
                  <button type="button" onClick={loadDetail} disabled={loading} title={t("Refresh IP details")}>
                    <RefreshCcw size={15} className={loading ? "spin" : ""} />
                  </button>
                  <button type="button" onClick={copyRaw} disabled={!detail.cscli} title={t("Copy raw output")}>
                    <Copy size={15} /> {copied ? t("Copied") : t("Copy")}
                  </button>
                </div>
              </div>
              {detail.cscliWarning && <div className="warning">{t("cscli: {warning}", { warning: detail.cscliWarning })}</div>}
              <div className="rawCommand">
                <code>{detail.cscliCommand || t("cscli command unavailable")}</code>
                <button type="button" onClick={copyCommand} disabled={!detail.cscliCommand} title={t("Copy cscli command")}>
                  <Copy size={14} /> {commandCopied ? t("Copied") : t("Copy command")}
                </button>
              </div>
              <pre>{detail.cscli || t("No cscli output for this IP.")}</pre>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// A ban that only comes from the community list (CAPI) or a subscribed list has no incident on this
// server, so there are no requests to show: the reason is the list and its scenario.
const isBlocklistOrigin = (origin) => /^(capi|lists)(:|$)/i.test(String(origin || "").trim());

function banDecisions(ban) {
  return ban?.decisions?.length ? ban.decisions : ban ? [{ scenario: ban.scenario, origin: ban.origin }] : [];
}

function blocklistOnly(ban) {
  const decisions = banDecisions(ban);
  return decisions.length > 0 && decisions.every((decision) => isBlocklistOrigin(decision.origin));
}

function BlocklistReasonBlock({ ban, actions }) {
  return (
    <div className="investigationBlock whyBanned">
      <div className="investigationHeader">
        <div>
          <h4><Search size={15} /> {t("Why was this IP banned?")}</h4>
        </div>
      </div>
      {banDecisions(ban).map((decision, index) => (
        <p key={index} className="investigationHint">
          <strong>{t("Blocked by {origin}", { origin: originLabel(decision.origin || "") })}</strong>
          {decision.scenario ? <> · {t("Reason: {scenario}", { scenario: decision.scenario })}</> : null}
          {" · "}{t("no incident on this server")}
        </p>
      ))}
      {actions && <p className="investigationHint">{t("Not an attack? Use \"Lift ban\" or \"Allow for 1 hour\" above.")}</p>}
    </div>
  );
}

// The alerts of this IP with the requests behind them, so it is clear what triggered the ban.
function WhyBannedBlock({ ip, banned, actions }) {
  const [why, setWhy] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await authedGet(`/api/ip/${encodeURIComponent(ip)}/why`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setWhy(payload);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [ip]);

  return (
    <div className="investigationBlock whyBanned">
      <div className="investigationHeader">
        <div>
          <h4><Search size={15} /> {t("Why was this IP banned?")}</h4>
          <p>{t("The requests CrowdSec saw behind each alert.")}</p>
        </div>
        <div className="investigationRunControls">
          <button type="button" onClick={load} disabled={loading}>
            <RefreshCcw size={14} className={loading ? "spin" : ""} /> {loading ? t("Waiting…") : why ? t("Reload") : t("Show")}</button>
        </div>
      </div>
      {error && <div className="warning">{error}</div>}
      {why && why.appBanHint && (
        <div className="warning" role="note">
          <strong>{t("Possibly banned by the app itself.")}</strong>{" "}
          {t("Every request was answered with 403. Apps like Home Assistant ban an address after failed logins (ip_bans.yaml) and then refuse all its requests; CrowdSec then sees an attack. If this is your own device: remove the address in the app, then allow it here.")}
        </div>
      )}
      {loading && <p className="investigationHint" role="status">{t("Waiting for sign-in or CrowdSec. If your browser asks for a passkey or password, confirm it.")}</p>}
      {why && why.alerts.length === 0 && why.decisions?.length > 0 && (
        <div role="note">
          {why.decisions.map((decision, index) => (
            <p key={index} className="investigationHint">
              <strong>{t("Blocked by {origin}", { origin: originLabel(decision.origin || "") })}</strong>
              {decision.scenario ? <> · {t("Reason: {scenario}", { scenario: decision.scenario })}</> : null}
              {" · "}{t("no incident on this server")}
            </p>
          ))}
        </div>
      )}
      {why && why.alerts.length === 0 && !(why.decisions?.length > 0) && <p className="investigationHint">{t("CrowdSec has no alert for this IP.")}</p>}
      {why && why.alerts.map((alert) => (
        <details key={alert.id} open>
          <summary>
            <strong title={alert.scenario}>{alert.scenario}</strong>
            <span>{formatRelativeTime(alert.createdAt)} · {t("{count} events", { count: alert.count })}</span>
          </summary>
          {alert.requests.length > 0 ? (
            <pre>{alert.requests.map((request) => `${request.status ?? "---"} ${request.method} ${request.host}${request.path}`.replace(/\s+/g, " ")).join("\n")}</pre>
          ) : (
            <p>{t("CrowdSec sent no request details for this alert.")}</p>
          )}
        </details>
      ))}
      {why && actions && (
        <p className="investigationHint">{banned ? t("Not an attack? Use \"Lift ban\" or \"Allow for 1 hour\" above.") : t("Not an attack? Use \"Allow for 1 hour\" above.")}</p>
      )}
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
      const response = await authedGet(`/api/investigation/ip/${encodeURIComponent(ip)}?${params}`);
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
          <h4><Search size={15} /> {t("Investigation")}</h4>
          <p>{t("Checks configured host logs for this IP in the selected {days}d window.", { days })}</p>
        </div>
        <div className="investigationRunControls">
          <label>
            <span>{t("Lines")}</span>
            <input
              type="number"
              min="1"
              max="200"
              step="1"
              value={lineLimit}
              onChange={(event) => setLineLimit(event.target.value)}
              onBlur={() => setLineLimit(clampLineLimit(lineLimit))}
              aria-label={t("Investigation sample lines")}
            />
          </label>
          <button type="button" onClick={loadInvestigation} disabled={loading}>
            <RefreshCcw size={14} className={loading ? "spin" : ""} /> {t("Run")}</button>
        </div>
      </div>

      {error && <div className="warning">{t("investigation: {error}", { error })}</div>}
      {!investigation && !error && (
        <p className="investigationHint">{t("Inspired by csfind: compare CrowdSec context with Zoraxy, Authelia, Proxmox, or other mounted logs.")}</p>
      )}
      {investigation && (
        <>
          {investigation.warning && <div className="warning">{t("investigation: {error}", { error: investigation.warning })}</div>}
          {investigation.fakeCrawlers?.length > 0 && <div className="warning">{t("Claims to be {crawler}, but the IP is not in the ranges the operator publishes: {details}", { crawler: investigation.fakeCrawlers.map((item) => item.crawler).join(", "), details: investigation.fakeCrawlers.map((item) => t("{crawler}: {requests} requests", { crawler: item.crawler, requests: item.requests })).join(", ") })}</div>}
          <div className="investigationGrid">
            <div>
              <span>{t("Hits")}</span>
              <strong>{investigation.totalHits}</strong>
            </div>
            <div>
              <span>{t("'403 (Forbidden)'")}</span>
              <strong>{investigation.totalForbidden}</strong>
            </div>
            <div title={buildActiveBanTitle(investigation.activeBans)}>
              <span>{t("Active Bans")}</span>
              <strong>{investigation.activeBans?.count || 0}</strong>
            </div>
            <div title={buildActiveBanTitle(investigation.activeBans)}>
              <span>{t("Ban since")}</span>
              <strong>{formatBanSince(investigation.activeBans?.since)}</strong>
            </div>
            <div title={buildActiveBanTitle(investigation.activeBans)}>
              <span>{t("Remaining")}</span>
              <strong>{formatBanRemaining(investigation.activeBans?.remaining)}</strong>
            </div>
            <div>
              <span>{t("Files")}</span>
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
                          <Search size={14} /> {t("Deep investigation")}</button>
                      )}
                      {t("{hits} hits · {forbidden} × 403 (Forbidden)", { hits: source.hits, forbidden: source.forbidden })}</span>
                  </summary>
                  {source.error && <div className="warning">{source.error}</div>}
                  {source.sampledLines.length > 0 ? (
                    <pre>{source.sampledLines.join("\n")}</pre>
                  ) : (
                    <p>{t("No matching sample lines in this window.")}</p>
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
