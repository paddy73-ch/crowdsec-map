import { useState } from "react";
import { changeOwnPassword, logoutSession, passwordLogin } from "../lib/actionFetch.js";
import { t } from "../i18n/index.js";

const roleLabel = (role) => ({ viewer: t("Viewer"), operator: t("Operator"), admin: t("Admin") })[role] || role;

// Who is signed in, the login form, sign-out and the own password (users are managed in Settings > Users).
const ssoMessage = (result) => ({
  denied: () => t("Single sign-on worked, but your account is in none of the groups that may use CrowdSec Map."),
  expired: () => t("The single sign-on attempt expired or came from another browser. Please try again."),
  failed: () => t("Single sign-on failed. The provider's answer was refused. Please try again."),
  unreachable: () => t("The single sign-on provider cannot be reached.")
})[result]?.();

export function AccountSettings({ auth, onAuthChanged, ssoResult }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(ssoMessage(ssoResult) ? { ok: false, text: ssoMessage(ssoResult) } : null);

  if (!auth?.authEnabled) return null;
  const user = auth.user;

  const run = async (task, done) => {
    setBusy(true);
    setMessage(null);
    try {
      await task();
      setMessage({ ok: true, text: done });
    } catch (error) {
      setMessage({ ok: false, text: error.message });
    } finally {
      setBusy(false);
    }
  };

  const signIn = (event) => {
    event.preventDefault();
    run(async () => {
      try {
        await passwordLogin(username.trim(), password, needsCode ? code : undefined);
      } catch (error) {
        // The password was right and the account asks for a code: show the field.
        if (error.totpRequired) setNeedsCode(true);
        throw error;
      }
      window.location.reload();
    }, t("Signed in."));
  };

  const signOut = () => run(async () => {
    await logoutSession();
    window.location.reload();
  }, t("Signed out in this browser."));

  const savePassword = (event) => {
    event.preventDefault();
    run(async () => {
      await changeOwnPassword(current, next);
      setCurrent("");
      setNext("");
      onAuthChanged?.();
    }, t("Password changed."));
  };

  return (
    <div className="settingsGroup accountSettings">
      <strong>{t("Account")}</strong>
      {user ? (
        <small>{t("Signed in as {name} ({role}).", { name: user.name, role: roleLabel(user.role) })}{user.builtin ? ` ${t("This is the login from the env file.")}` : ""}{user.sso ? ` ${t("You signed in through single sign-on; your role comes from the provider's groups.")}` : ""}</small>
      ) : (
        <small>{auth.scope === "actions" ? t("Not signed in. Everyone can look; changes ask for a login.") : t("Not signed in.")}</small>
      )}
      {!user && (
        <form className={auth.sso ? "homeInputs accountForm accountWithSso" : "homeInputs accountForm"} onSubmit={signIn}>
          <label><span>{t("User name")}</span><input type="text" value={username} autoComplete="username" maxLength={60} onChange={(event) => setUsername(event.target.value)} /></label>
          <label><span>{t("Password")}</span><input type="password" value={password} autoComplete="current-password" maxLength={200} onChange={(event) => setPassword(event.target.value)} /></label>
          {needsCode && <label className="accountCode"><span>{t("Code from your authenticator app (or a recovery code)")}</span><input type="text" value={code} autoComplete="one-time-code" maxLength={12} autoFocus onChange={(event) => setCode(event.target.value)} /></label>}
          <button type="submit" disabled={busy || !username.trim() || !password || (needsCode && !code.trim())}>{t("Sign in")}</button>
        </form>
      )}
      {!user && auth.sso && (
        <div className="homeInputs accountSso">
          <button type="button" onClick={() => { window.location.href = "/api/auth/oidc/login"; }}>{auth.sso.label ? t("Sign in with {name}", { name: auth.sso.label }) : t("Sign in with single sign-on")}</button>
        </div>
      )}
      {user && !user.builtin && !user.sso && (
        <form className="homeInputs accountForm" onSubmit={savePassword}>
          <label><span>{t("Current password")}</span><input type="password" value={current} autoComplete="current-password" maxLength={200} onChange={(event) => setCurrent(event.target.value)} /></label>
          <label><span>{t("New password")}</span><input type="password" value={next} autoComplete="new-password" maxLength={200} onChange={(event) => setNext(event.target.value)} /></label>
          <button type="submit" disabled={busy || !current || !next}>{t("Change password")}</button>
        </form>
      )}
      {user && auth.sessionLogin && (
        <div className="homeInputs accountSignOut"><button type="button" disabled={busy} onClick={signOut}>{t("Sign out")}</button></div>
      )}
      {user && !auth.sessionLogin && <small>{t("Signed in through the browser's login prompt. To switch users, open the page in a private window.")}</small>}
      {message && <small className={message.ok ? "" : "homeError"}>{message.text}</small>}
    </div>
  );
}
