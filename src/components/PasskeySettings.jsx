import { useCallback, useEffect, useState } from "react";
import { loadAuthStatus, logoutSession, registerPasskey, removePasskey } from "../lib/actionFetch.js";

// Why passkeys cannot be used on this address (null when they can).
function passkeyBlocker() {
  if (typeof window === "undefined") return null;
  const { protocol, hostname } = window.location;
  const isLocalhost = hostname === "localhost" || hostname.endsWith(".localhost");
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith("[") || hostname.includes(":");
  if (isIp) return "Passkeys do not work on an IP address. Open the map through an https:// address with a domain name, for example via your reverse proxy. The password keeps working here.";
  if (protocol !== "https:" && !isLocalhost) return "Passkeys need HTTPS. You opened the map over http://. Open it through its https:// address with a domain name. The password keeps working here.";
  if (!window.isSecureContext || !window.PublicKeyCredential) return "This browser does not offer passkeys on this address. Use a current browser over https://.";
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
    return <div className="settingsGroup passkeySettings"><strong>Passkeys</strong><small className="homeError">Could not load the login status. Reload the page.</small></div>;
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
      setMessage({ ok: false, text: error?.name === "NotAllowedError" ? "Cancelled." : error.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settingsGroup passkeySettings">
      <strong>Passkeys</strong>
      <small>
        Confirm changes (delete decision, allowlist, update) with a passkey instead of the password. The password keeps working.
      </small>
      {blocker && <small className="passkeyNotice" role="note">{blocker}</small>}
      {status.passkeys.length > 0 && (
        <ul className="passkeyList">
          {status.passkeys.map((passkey) => (
            <li key={passkey.id}>
              <span>{passkey.name}<small> · {new Date(passkey.createdAt).toLocaleDateString()}</small></span>
              <button type="button" disabled={busy} onClick={() => run(() => removePasskey(passkey.id), "Passkey removed.")}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {supported && (
        <div className="homeInputs passkeyForm">
          <label><span>Name</span><input type="text" value={name} maxLength={60} placeholder="e.g. MacBook" onChange={(event) => setName(event.target.value)} /></label>
          <button type="button" disabled={busy} onClick={() => run(() => registerPasskey(name || "Passkey").then(() => setName("")), "Passkey added.")}>Add passkey</button>
          {status.passkeyCount > 0 && <button type="button" disabled={busy} onClick={() => run(logoutSession, "Signed out in this browser.")}>Sign out</button>}
        </div>
      )}
      {message && <small className={message.ok ? "" : "homeError"}>{message.text}</small>}
    </div>
  );
}
