import { useState } from "react";
import { t } from "../i18n/index.js";
import { actionFetch } from "../lib/actionFetch.js";

// Lift the ban or allow an IP for one hour, with a confirmation for that exact IP.
// A tap on a ban message opens this dialog; nothing runs until Confirm is pressed.
export function IpQuickActions({ ip, banned, actions }) {
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      const unban = pending === "unban";
      const response = await actionFetch(unban ? "/api/actions/delete-decision" : "/api/actions/allowlist", { body: unban ? { ip } : { ip, duration: "1h" } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setResult({ ok: true, text: unban ? t("Ban lifted. The IP can be banned again if it keeps attacking.") : t("IP allowed for 1 hour and its decisions removed.") });
      actions.onDone?.();
    } catch (error) {
      setResult({ ok: false, text: error.message });
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  const confirmText = pending === "unban"
    ? t("Lift the ban on {ip}? The IP can be banned again if it keeps attacking.", { ip })
    : t("Allow {ip} for 1 hour and remove its decisions? After that CrowdSec removes it from the allowlist.", { ip });

  return (
    <div className="eventActions ipQuickActions">
      {actions.demo && <small className="passkeyNotice" role="note">{t("Demo: this is only simulated. Decisions and allowlist entries change in this browser only; nothing is sent to CrowdSec.")}</small>}
      {result && <p className={`eventActionResult ${result.ok ? "ok" : "error"}`} role="status">{result.text}</p>}
      {pending ? (
        <div className="eventActionConfirm">
          <p>{confirmText}</p>
          <div>
            <button type="button" disabled={busy} onClick={() => setPending(null)}>{t("Cancel")}</button>
            <button type="button" className="danger" disabled={busy} onClick={run}>{busy ? t("Working…") : t("Confirm")}</button>
          </div>
        </div>
      ) : (
        <div className="eventActionButtons">
          <button type="button" disabled={!banned} title={banned ? undefined : t("No active ban for this IP")} onClick={() => { setResult(null); setPending("unban"); }}>{t("Lift ban")}</button>
          {actions.allowlist && <button type="button" onClick={() => { setResult(null); setPending("allow1h"); }}>{t("Allow for 1 hour")}</button>}
        </div>
      )}
    </div>
  );
}
