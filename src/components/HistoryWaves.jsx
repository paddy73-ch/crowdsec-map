import { useCallback, useEffect, useState } from "react";
import { RefreshCcw, ShieldBan } from "lucide-react";
import { actionFetch } from "../lib/actionFetch.js";
import { formatRelativeTime } from "../lib/format.js";
import { t } from "../i18n/index.js";

const BAN_DURATION_OPTIONS = [["15m", t("15 minutes")], ["1h", t("1 hour")], ["4h", t("4 hours")], ["24h", t("24 hours")], ["7d", t("7 days")]];

const waveId = (item) => `${item.asNumber}-${item.scenario}-${item.firstSeen}`;

// Ban button of one wave: asks the server what would happen (dry run), then bans on confirmation.
// The server finds the addresses itself; it skips protected, own and already banned ones.
function WaveBan({ item, onDone }) {
  const [step, setStep] = useState("idle");
  const [duration, setDuration] = useState("24h");
  const [plan, setPlan] = useState(null);
  const [message, setMessage] = useState(null);
  const body = (extra = {}) => ({ asNumber: item.asNumber, scenario: item.scenario, firstSeen: item.firstSeen, duration, ...extra });

  const check = async (nextDuration = duration) => {
    setStep("checking");
    setMessage(null);
    try {
      const response = await actionFetch("/api/actions/ban-wave", { body: { ...body({ duration: nextDuration }), dryRun: true } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setPlan(payload);
      setStep("confirm");
    } catch (error) {
      setMessage({ ok: false, text: error.message });
      setStep("idle");
    }
  };

  const ban = async () => {
    setStep("banning");
    try {
      const response = await actionFetch("/api/actions/ban-wave", { body: body() });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      const failed = payload.failed?.length || 0;
      setMessage({ ok: failed === 0, text: failed > 0 ? t("{count} IPs banned, {failed} failed: {error}", { count: payload.banned, failed, error: payload.failed[0].error }) : t("{count} IPs banned.", { count: payload.banned }) });
      onDone?.();
    } catch (error) {
      setMessage({ ok: false, text: error.message });
    } finally {
      setStep("idle");
      setPlan(null);
    }
  };

  const durationLabel = BAN_DURATION_OPTIONS.find(([value]) => value === duration)?.[1] || duration;
  return (
    <div className="waveBan">
      {step !== "confirm" && step !== "banning" && (
        <button type="button" className="waveBanButton" disabled={step === "checking"} onClick={() => check()}>
          <ShieldBan size={14} /> {step === "checking" ? t("Checking…") : t("Ban wave")}
        </button>
      )}
      {(step === "confirm" || step === "banning") && plan && (
        <span className="whitelistConfirm">
          <select value={duration} disabled={step === "banning"} onChange={(event) => { setDuration(event.target.value); check(event.target.value); }} aria-label={t("Ban duration")}>
            {BAN_DURATION_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {plan.wouldBan === 0
            ? t("Nothing to ban: all {total} IPs are already banned or protected.", { total: plan.total })
            : t("Ban {count} IPs of {provider} for {duration}?", { count: plan.wouldBan, provider: item.provider, duration: durationLabel })}
          {(plan.alreadyBanned > 0 || plan.protected.length > 0) && (
            <em title={plan.protected.map((entry) => `${entry.ip}: ${entry.reason}`).join("\n")}>
              {t("Skipped: {banned} already banned, {protected} protected.", { banned: plan.alreadyBanned, protected: plan.protected.length })}
            </em>
          )}
          <button type="button" disabled={step === "banning"} onClick={() => { setStep("idle"); setPlan(null); }}>{t("Cancel")}</button>
          {plan.wouldBan > 0 && <button type="button" className="danger" disabled={step === "banning"} onClick={ban}>{step === "banning" ? t("Banning…") : t("Confirm")}</button>}
        </span>
      )}
      {message && <span className={`eventActionResult ${message.ok ? "ok" : "error"}`} role="status">{message.text}</span>}
    </div>
  );
}

export function HistoryWaves({ days, canBan = false }) {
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
                {canBan && <th>{t("Action")}</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={waveId(item)} title={t("e.g. {examples}", { examples: item.examples.join(", ") })}>
                  <td><strong title={item.provider}>{item.provider}</strong>{item.active && <em className="waveActive"> {t("active")}</em>}</td>
                  <td>{item.scenario}</td>
                  <td>{item.ips}</td>
                  <td>{item.alerts}</td>
                  <td>{item.topCountry}</td>
                  <td title={item.firstSeen}>{formatRelativeTime(item.firstSeen)}</td>
                  <td title={item.lastSeen}>{formatRelativeTime(item.lastSeen)}</td>
                  {canBan && <td><WaveBan item={item} onDone={load} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
