import { useCallback, useEffect, useState } from "react";
import { Search, ShieldCheck } from "lucide-react";
import { Metric } from "../components/Metrics.jsx";
import { isIpv4 } from "../lib/format.js";
import { actionFetch } from "../lib/actionFetch.js";
import { demoHeaders, hasDemoState, resetDemoState } from "../lib/demoState.js";

export function WhitelistsView({ onSelectIp, refreshSeconds, refreshSignal }) {
  const [data, setData] = useState(null);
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
      setAddResult({ ok: true, text: `${ip} added to ${payload.allowlist || "the allowlist"}${payload.expiration ? ` for ${payload.expiration}` : ""}; existing decisions removed.` });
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
      setAddResult({ ok: true, text: `${value} removed from ${listName}.` });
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
        <Metric icon={<ShieldCheck />} label="Allowlists" value={data?.lists?.length || 0} />
        <Metric icon={<Search />} label="Allowlisted entries" value={data?.total || 0} />
      </div>
      {data?.available && data.actionsEnabled && (
        <form className="whitelistAddForm" onSubmit={addIp}>
          <input value={newIp} onChange={(event) => setNewIp(event.target.value)} placeholder="IP address to allowlist, e.g. 203.0.113.7" aria-label="IP address to allowlist" spellCheck="false" />
          <select value={duration} onChange={(event) => setDuration(event.target.value)} aria-label="Allowlist duration">
            <option value="permanent">Permanent</option>
            <option value="15m">15 minutes</option>
            <option value="1h">1 hour</option>
            <option value="24h">24 hours</option>
          </select>
          <button type="submit" disabled={adding || !newIp.trim()}>{adding ? "Adding…" : "Add to cs_map_allow"}</button>
        </form>
      )}
      {data?.demoMode && (
        <p className="whitelistDescription" role="note">
          Demo: adding and removing is only simulated and stored in this browser, nobody else sees it.
          {hasDemoState() && <> <button type="button" className="whitelistRemove" onClick={() => { resetDemoState(); load(); }}>Reset demo changes</button></>}
        </p>
      )}
      {addResult && <p className={`eventActionResult ${addResult.ok ? "ok" : "error"}`} role="status">{addResult.text}</p>}
      {error && <div className="warning">whitelists: {error}</div>}
      {!error && data?.warning && <div className="warning">{data.warning}</div>}
      {!error && loading && !data && <div className="modalLoading">Loading CrowdSec allowlists...</div>}
      {data?.available && data.lists.length === 0 && <p className="empty">No allowlists found</p>}
      {data?.lists?.map((list) => (
        <div className="decisionsTableWrap whitelistList" key={list.name}>
          <h3>{list.name} <small>{list.items.length} {list.items.length === 1 ? "entry" : "entries"}</small></h3>
          {list.description && <p className="whitelistDescription">{list.description}</p>}
          {list.error && <div className="warning">{list.error}</div>}
          {list.items.length > 0 && (
            <table className="decisionsTable">
              <thead><tr><th>Value</th><th>Description</th><th>Added</th><th>Expires</th>{data.actionsEnabled && <th></th>}</tr></thead>
              <tbody>
                {list.items.map((item) => (
                  <tr className={isIpv4(item.value) ? "clickableRow" : ""} key={item.value} onClick={() => isIpv4(item.value) && onSelectIp(item.value)}>
                    <td><strong>{item.value}</strong></td>
                    <td>{item.description || "–"}</td>
                    <td>{item.createdAt ? new Date(item.createdAt).toLocaleString() : "–"}</td>
                    <td>{item.expiration && !item.expiration.startsWith("0001") ? new Date(item.expiration).toLocaleString() : "never"}</td>
                    {data.actionsEnabled && (
                      <td className="whitelistRemoveCell" onClick={(event) => event.stopPropagation()}>
                        {confirming?.list === list.name && confirming.value === item.value ? (
                          <span className="whitelistConfirm">
                            Remove?
                            <button type="button" className="danger" disabled={removing} onClick={() => removeEntry(list.name, item.value)}>{removing ? "…" : "Yes"}</button>
                            <button type="button" disabled={removing} onClick={() => setConfirming(null)}>No</button>
                          </span>
                        ) : (
                          <button type="button" className="whitelistRemove" aria-label={`Remove ${item.value} from ${list.name}`} title="Remove from allowlist" onClick={() => setConfirming({ list: list.name, value: item.value })}>Remove</button>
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
