import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, ShieldCheck } from "lucide-react";
import { Metric } from "../components/Metrics.jsx";
import { isIpv4 } from "../lib/format.js";
import { actionFetch } from "../lib/actionFetch.js";
import { demoHeaders, hasDemoState, resetDemoState } from "../lib/demoState.js";
import { activeLocale, t } from "../i18n/index.js";

export function WhitelistsView({ onSelectIp, refreshSeconds, refreshSignal, canOperate = true }) {
  const [rawData, setData] = useState(null);
  // Viewers (see Settings > Users) cannot change the list, so the buttons are hidden.
  const data = useMemo(() => (rawData && !canOperate ? { ...rawData, actionsEnabled: false } : rawData), [rawData, canOperate]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/allowlists", { headers: demoHeaders() });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setData(payload);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const [newIp, setNewIp] = useState("");
  const [duration, setDuration] = useState("permanent");
  const [adding, setAdding] = useState(false);
  const [addResult, setAddResult] = useState(null);
  const addIp = async (event) => {
    event.preventDefault();
    const ip = newIp.trim();
    if (!ip) return;
    setAdding(true);
    setAddResult(null);
    try {
      const response = await actionFetch("/api/actions/allowlist", { body: { ip, duration } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setAddResult({ ok: true, text: payload.expiration ? t("{ip} added to {list} for {expiration}; existing decisions removed.", { ip, list: payload.allowlist || t("the allowlist"), expiration: payload.expiration }) : t("{ip} added to {list}; existing decisions removed.", { ip, list: payload.allowlist || t("the allowlist") }) });
      setNewIp("");
      load();
    } catch (addError) {
      setAddResult({ ok: false, text: addError.message });
    } finally {
      setAdding(false);
    }
  };

  const [confirming, setConfirming] = useState(null);
  const [removing, setRemoving] = useState(false);
  const removeEntry = async (listName, value) => {
    setRemoving(true);
    setAddResult(null);
    try {
      const response = await actionFetch("/api/actions/allowlist-remove", { body: { list: listName, value } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setAddResult({ ok: true, text: t("{value} removed from {listName}.", { value, listName }) });
      load();
    } catch (removeError) {
      setAddResult({ ok: false, text: removeError.message });
    } finally {
      setRemoving(false);
      setConfirming(null);
    }
  };

  useEffect(() => { load(); }, [load, refreshSignal]);
  useEffect(() => {
    const interval = window.setInterval(load, refreshSeconds * 1000);
    return () => window.clearInterval(interval);
  }, [load, refreshSeconds]);

  return (
    <section className="decisionsView whitelistsView">
      <div className="decisionsSummary">
        <Metric icon={<ShieldCheck />} label={t("Allowlists")} value={data?.lists?.length || 0} />
        <Metric icon={<Search />} label={t("Allowlisted entries")} value={data?.total || 0} />
      </div>
      {data?.available && data.actionsEnabled && (
        <form className="whitelistAddForm" onSubmit={addIp}>
          <input value={newIp} onChange={(event) => setNewIp(event.target.value)} placeholder={t("IP address to allowlist, e.g. 203.0.113.7")} aria-label={t("IP address to allowlist")} spellCheck="false" />
          <select value={duration} onChange={(event) => setDuration(event.target.value)} aria-label={t("Allowlist duration")}>
            <option value="permanent">{t("Permanent")}</option>
            <option value="15m">{t("15 minutes")}</option>
            <option value="1h">{t("1 hour")}</option>
            <option value="24h">{t("24 hours")}</option>
          </select>
          <button type="submit" disabled={adding || !newIp.trim()}>{adding ? t("Adding…") : t("Add to cs_map_allow")}</button>
        </form>
      )}
      {data?.demoMode && (
        <p className="whitelistDescription" role="note">{t("Demo: adding and removing is only simulated and stored in this browser, nobody else sees it.")}{hasDemoState() && <> <button type="button" className="whitelistRemove" onClick={() => { resetDemoState(); load(); }}>{t("Reset demo changes")}</button></>}
        </p>
      )}
      {addResult && <p className={`eventActionResult ${addResult.ok ? "ok" : "error"}`} role="status">{addResult.text}</p>}
      {error && <div className="warning">{t("whitelists: {error}", { error })}</div>}
      {!error && data?.warning && <div className="warning">{data.warning}</div>}
      {!error && loading && !data && <div className="modalLoading">{t("Loading CrowdSec allowlists...")}</div>}
      {data?.available && data.lists.length === 0 && <p className="empty">{t("No allowlists found")}</p>}
      {data?.lists?.map((list) => (
        <div className="decisionsTableWrap whitelistList" key={list.name}>
          <h3>{list.name} <small>{list.items.length} {list.items.length === 1 ? t("entry") : t("entries")}</small></h3>
          {list.description && <p className="whitelistDescription">{list.description}</p>}
          {list.error && <div className="warning">{list.error}</div>}
          {list.items.length > 0 && (
            <table className="decisionsTable">
              <thead><tr><th>{t("Value")}</th><th>{t("Description")}</th><th>{t("Added")}</th><th>{t("Expires")}</th>{data.actionsEnabled && <th></th>}</tr></thead>
              <tbody>
                {list.items.map((item) => (
                  <tr className={isIpv4(item.value) ? "clickableRow" : ""} key={item.value} onClick={() => isIpv4(item.value) && onSelectIp(item.value)}>
                    <td><strong>{item.value}</strong></td>
                    <td>{item.description || "–"}</td>
                    <td>{item.createdAt ? new Date(item.createdAt).toLocaleString(activeLocale()) : "–"}</td>
                    <td>{item.expiration && !item.expiration.startsWith("0001") ? new Date(item.expiration).toLocaleString(activeLocale()) : t("never")}</td>
                    {data.actionsEnabled && (
                      <td className="whitelistRemoveCell" onClick={(event) => event.stopPropagation()}>
                        {confirming?.list === list.name && confirming.value === item.value ? (
                          <span className="whitelistConfirm">{t("Remove?")}<button type="button" className="danger" disabled={removing} onClick={() => removeEntry(list.name, item.value)}>{removing ? "…" : t("Yes")}</button>
                            <button type="button" disabled={removing} onClick={() => setConfirming(null)}>{t("No")}</button>
                          </span>
                        ) : (
                          <button type="button" className="whitelistRemove" aria-label={t("Remove {value} from {name}", { value: item.value, name: list.name })} title={t("Remove from allowlist")} onClick={() => setConfirming({ list: list.name, value: item.value })}>{t("Remove")}</button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
    </section>
  );
}
