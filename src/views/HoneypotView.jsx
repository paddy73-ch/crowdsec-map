import { useCallback, useEffect, useState } from "react";
import { Activity, Download, KeyRound, RefreshCcw, TerminalSquare, UserRoundSearch } from "lucide-react";
import { Metric } from "../components/Metrics.jsx";
import { formatRelativeTime } from "../lib/format.js";
import { t } from "../i18n/index.js";
import { authedGet } from "../lib/actionFetch.js";
import { downloadJson, todayStamp } from "../lib/download.js";

const DAYS_OPTIONS = [1, 7, 30, 90];

function TopList({ title, items, empty }) {
  const max = Math.max(1, ...(items || []).map((item) => item.count));
  return (
    <div className="honeypotTop">
      <h3>{title}</h3>
      {!items?.length ? <p className="historySourceNote">{empty}</p> : (
        <ol>
          {items.map((item) => (
            <li key={item.value}>
              <span className="honeypotValue" title={item.value}>{item.value}</span>
              <span className="honeypotCount" title={t("{ips} IPs", { ips: item.ips })}>{item.count}</span>
              <i style={{ width: `${Math.max(3, (item.count / max) * 100)}%` }} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function formatDuration(seconds) {
  if (!seconds) return "-";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
}

export function HoneypotView({ refreshSignal, onSelectIp }) {
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState("");
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await authedGet(`/api/honeypot?days=${days}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setData(payload);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => { load(); }, [load, refreshSignal]);

  // The page shows at most 200 sessions; the export asks the server for every session of the period.
  async function exportSessions() {
    setExporting(true);
    setError("");
    try {
      const response = await authedGet(`/api/export/honeypot?days=${days}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      downloadJson(`honeypot-sessions-${todayStamp()}.json`, payload);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="historyView honeypotView">
      <div className="historyControls">
        <div className="segmented" role="group" aria-label={t("Honeypot time range")}>
          {DAYS_OPTIONS.map((value) => (
            <button type="button" className={days === value ? "active" : ""} key={value} onClick={() => setDays(value)}>{value}d</button>
          ))}
        </div>
        <button type="button" className="historyRefresh" onClick={load} disabled={loading} title={t("Refresh honeypot sessions")}>
          <RefreshCcw size={16} className={loading ? "spin" : ""} />
        </button>
        <button type="button" className="honeypotExport" title={t("Download the honeypot sessions of this time range as a JSON file")} onClick={exportSessions} disabled={exporting || !data?.enabled || !data.totals?.sessions}><Download size={16} /> {t("Export")}</button>
      </div>

      {error && <div className="warning">{error}</div>}

      {data && !data.enabled && (
        <div className="historyEmpty">
          <strong>{t("Honeypot sessions are off")}</strong>
          <span>{t("Mount the Cowrie log folder read-only into the container and set HONEYPOT_LOG_DIR. See docs/honeypot.md.")}</span>
        </div>
      )}

      {data?.enabled && (
        <>
          {data.error && <div className="warning">{t("Could not read the honeypot logs: {error}", { error: data.error })}</div>}
          <div className="historySummary honeypotSummary">
            <Metric icon={<UserRoundSearch />} label={t("Sessions")} value={data.totals.sessions} />
            <Metric icon={<Activity />} label={t("Attacker IPs")} value={data.totals.ips} />
            <Metric icon={<KeyRound />} label={t("Logins tried")} value={`${data.totals.logins} (${data.totals.successes} ok)`} />
            <Metric icon={<TerminalSquare />} label={t("Commands")} value={data.totals.commands} />
          </div>

          <div className="honeypotTopGrid">
            <TopList title={t("Top passwords")} items={data.topPasswords} empty={t("No login attempts yet.")} />
            <TopList title={t("Top usernames")} items={data.topUsernames} empty={t("No login attempts yet.")} />
            <TopList title={t("Top commands")} items={data.topCommands} empty={t("No commands yet.")} />
            <TopList title={t("SSH clients")} items={data.topClients} empty={t("No client versions yet.")} />
          </div>
          {data.topDownloads?.length > 0 && <TopList title={t("Download attempts (never fetched)")} items={data.topDownloads} empty="" />}

          <p className="historySourceNote">{t("Everything shown here was typed by attackers. It is displayed as plain text and never executed. Kept for {days} days.", { days: Math.round(data.retentionDays || 90) })}</p>

          <div className="historyTableWrap">
            {data.sessions.length === 0 ? (
              <div className="historyEmpty"><strong>{t("No sessions in this window")}</strong><span>{t("Sessions appear once the honeypot sees contact.")}</span></div>
            ) : (
              <table className="historyTable">
                <thead>
                  <tr><th>{t("Started")}</th><th>{t("IP")}</th><th>{t("Country")}</th><th>{t("Logins")}</th><th>{t("Commands")}</th><th>{t("Duration")}</th><th>{t("Client")}</th></tr>
                </thead>
                <tbody>
                  {data.sessions.map((session) => (
                    <HoneypotRow key={session.id} session={session} open={openId === session.id} onToggle={() => setOpenId(openId === session.id ? "" : session.id)} onSelectIp={onSelectIp} />
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function HoneypotRow({ session, open, onToggle, onSelectIp }) {
  return (
    <>
      <tr className="clickableRow" onClick={onToggle}>
        <td title={session.startedAt}>{formatRelativeTime(session.startedAt)}</td>
        <td>
          <button type="button" className="honeypotIp" onClick={(event) => { event.stopPropagation(); onSelectIp?.(session.ip); }}>{session.ip}</button>
          <span className="honeypotProto"> {session.protocol}</span>
        </td>
        <td>{session.country}</td>
        <td>{session.logins}{session.loggedIn ? " (in)" : ""}</td>
        <td>{session.commandCount}</td>
        <td>{formatDuration(session.duration)}</td>
        <td title={session.client}>{session.client || "-"}</td>
      </tr>
      {open && (
        <tr className="honeypotDetail">
          <td colSpan={7}>
            {session.credentials.length > 0 && (
              <div><strong>{t("Logins")}</strong><pre>{session.credentials.map((item) => `${item.success ? "OK  " : "fail"} ${item.username} / ${item.password}`).join("\n")}</pre></div>
            )}
            {session.commands.length > 0 && (
              <div><strong>{t("Commands")}</strong><pre>{session.commands.join("\n")}</pre></div>
            )}
            {!session.credentials.length && !session.commands.length && <span>{t("No logins or commands in this session.")}</span>}
          </td>
        </tr>
      )}
    </>
  );
}
