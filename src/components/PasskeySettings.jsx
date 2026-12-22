import { useCallback, useEffect, useState } from "react";
import { loadAuthStatus, logoutSession, registerPasskey, removePasskey } from "../lib/actionFetch.js";
import { activeLocale, t } from "../i18n/index.js";

// Why passkeys cannot be used on this address (null when they can).
function passkeyBlocker() {
  if (typeof window === "undefined") return null;
  const { protocol, hostname } = window.location;
  const isLocalhost = hostname === "localhost" || hostname.endsWith(".localhost");
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith("[") || hostname.includes(":");
  if (isIp) return t("Passkeys do not work on an IP address. Open the map through an https:// address with a domain name, for example via your reverse proxy. The password keeps working here.");
  if (protocol !== "https:" && !isLocalhost) return t("Passkeys need HTTPS. You opened the map over http://. Open it through its https:// address with a domain name. The password keeps working here.");
  if (!window.isSecureContext || !window.PublicKeyCredential) return t("This browser does not offer passkeys on this address. Use a current browser over https://.");
  return null;
}

// Passkeys for the optional login (AUTH_USER/AUTH_PASSWORD). Needs HTTPS.
export function PasskeySettings() {
  const [status, setStatus] = useState(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const [loadFailed, setLoadFailed] = useState(false);
  const refresh = useCallback(() => loadAuthStatus().then((next) => { setStatus(next); setLoadFailed(false); }).catch(() => setLoadFailed(true)), []);
  useEffect(() => { refresh(); }, [refresh]);

  if (loadFailed && !status) {
    return <div className="settingsGroup passkeySettings"><strong>{t("Passkeys")}</strong><small className="homeError">{t("Could not load the login status. Reload the page.")}</small></div>;
  }
  if (!status?.authEnabled) return null;

  const blocker = passkeyBlocker();
  const supported = !blocker;

  const run = async (task, done) => {
    setBusy(true);
    setMessage(null);
    try {
      await task();
      setMessage({ ok: true, text: done });
      await refresh();
    } catch (error) {
      setMessage({ ok: false, text: error?.name === "NotAllowedError" ? t("Cancelled.") : error.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settingsGroup passkeySettings">
      <strong>{t("Passkeys")}</strong>
      <small>{t("Confirm changes (delete decision, allowlist, update) with a passkey instead of the password. The password keeps working.")}</small>
      {blocker && <small className="passkeyNotice" role="note">{blocker}</small>}
      {status.passkeys.length > 0 && (
        <ul className="passkeyList">
          {status.passkeys.map((passkey) => (
            <li key={passkey.id}>
              <span>{passkey.name}<small> · {new Date(passkey.createdAt).toLocaleDateString(activeLocale())}</small></span>
              <button type="button" disabled={busy} onClick={() => run(() => removePasskey(passkey.id), t("Passkey removed."))}>{t("Remove")}</button>
            </li>
          ))}
        </ul>
      )}
      {supported && (
        <div className="homeInputs passkeyForm">
          <label><span>{t("Name")}</span><input type="text" value={name} maxLength={60} placeholder={t("e.g. MacBook")} onChange={(event) => setName(event.target.value)} /></label>
          <button type="button" disabled={busy} onClick={() => run(() => registerPasskey(name || t("Passkey")).then(() => setName("")), t("Passkey added."))}>{t("Add passkey")}</button>
          {status.passkeyCount > 0 && <button type="button" disabled={busy} onClick={() => run(logoutSession, t("Signed out in this browser."))}>{t("Sign out")}</button>}
        </div>
      )}
      {message && <small className={message.ok ? "" : "homeError"}>{message.text}</small>}
    </div>
  );
}
