import { useState } from "react";
import { totpCall } from "../lib/actionFetch.js";
import { t, tp } from "../i18n/index.js";

// Settings > Account: two-factor sign-in with an authenticator app (TOTP).
// Turn on: password -> QR code -> first code -> recovery codes (shown once).
export function TotpSettings({ auth, onAuthChanged }) {
  const [step, setStep] = useState("idle"); // idle | password | scan | codes | disable | recovery
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState(null);
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const info = auth?.totp;
  if (!auth?.authEnabled || !auth.user || !info) return null;

  const reset = (next = "idle") => {
    setStep(next);
    setPassword("");
    setCode("");
    setMessage(null);
  };

  const run = async (task) => {
    setBusy(true);
    setMessage(null);
    try {
      await task();
    } catch (error) {
      setMessage({ ok: false, text: error.message });
    } finally {
      setBusy(false);
    }
  };

  const start = (event) => {
    event.preventDefault();
    run(async () => {
      setSetup(await totpCall("setup", { password }));
      setPassword("");
      setStep("scan");
    });
  };

  const confirm = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await totpCall("enable", { code });
      setRecoveryCodes(result.recoveryCodes);
      setSetup(null);
      setCode("");
      setStep("codes");
      onAuthChanged?.();
    });
  };

  const turnOff = (event) => {
    event.preventDefault();
    run(async () => {
      await totpCall("disable", { password, code });
      reset();
      setMessage({ ok: true, text: t("Two-factor is off.") });
      onAuthChanged?.();
    });
  };

  const newCodes = (event) => {
    event.preventDefault();
    run(async () => {
      const result = await totpCall("recovery", { password, code });
      setRecoveryCodes(result.recoveryCodes);
      reset("codes");
      onAuthChanged?.();
    });
  };

  const copyCodes = () => {
    navigator.clipboard?.writeText(recoveryCodes.join("\n")).then(
      () => setMessage({ ok: true, text: t("Copied.") }),
      () => setMessage({ ok: false, text: t("Copying is not possible here. Write the codes down.") })
    );
  };

  const unavailable = !info.available
    ? (auth.scope === "all"
      ? t("Two-factor needs AUTH_SCOPE=actions: with AUTH_SCOPE=all the browser's password prompt asks for the login, and it cannot take a code.")
      : t("Two-factor needs a user name and password. Sign in with them to set it up."))
    : "";

  return (
    <div className="settingsGroup totpSettings">
      <strong>{t("Two-factor sign-in")}</strong>
      {step === "idle" && (
        <>
          <small>{info.enabled
            ? `${t("On. You enter a code from your authenticator app when you sign in.")} ${tp("{count} recovery code left.", "{count} recovery codes left.", info.recoveryLeft)}`
            : t("Off. Turn it on to ask for a code from an authenticator app (TOTP) after the password.")}</small>
          {info.enabled && info.recoveryLeft <= 2 && <small className="homeError">{t("Only a few recovery codes are left. Create new ones.")}</small>}
          {unavailable && !info.enabled && <small>{unavailable}</small>}
          <div className="totpActions">
            {!info.enabled && <button type="button" disabled={busy || !info.available} onClick={() => reset("password")}>{t("Turn on")}</button>}
            {info.enabled && <button type="button" disabled={busy} onClick={() => reset("recovery")}>{t("New recovery codes")}</button>}
            {info.enabled && <button type="button" disabled={busy} onClick={() => reset("disable")}>{t("Turn off")}</button>}
          </div>
        </>
      )}
      {step === "password" && (
        <form className="totpForm" onSubmit={start}>
          <small>{t("Enter your password to start.")}</small>
          <label><span>{t("Password")}</span><input type="password" value={password} autoComplete="current-password" maxLength={200} onChange={(event) => setPassword(event.target.value)} /></label>
          <div className="totpActions">
            <button type="submit" disabled={busy || !password}>{t("Continue")}</button>
            <button type="button" disabled={busy} onClick={() => reset()}>{t("Cancel")}</button>
          </div>
        </form>
      )}
      {step === "scan" && setup && (
        <form className="totpForm" onSubmit={confirm}>
          <small>{t("Scan the QR code with your authenticator app, or type the key in. Then enter the 6-digit code the app shows.")}</small>
          <img className="totpQr" alt={t("QR code for the authenticator app")} src={`data:image/svg+xml;utf8,${encodeURIComponent(setup.qr)}`} />
          <small>{t("Key")}: <code className="totpSecret">{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code></small>
          <label><span>{t("Code")}</span><input type="text" inputMode="numeric" autoComplete="one-time-code" value={code} maxLength={7} onChange={(event) => setCode(event.target.value)} /></label>
          <div className="totpActions">
            <button type="submit" disabled={busy || code.replace(/\s/g, "").length !== 6}>{t("Turn on")}</button>
            <button type="button" disabled={busy} onClick={() => { setSetup(null); reset(); }}>{t("Cancel")}</button>
          </div>
        </form>
      )}
      {step === "codes" && (
        <div className="totpForm">
          <small>{t("Two-factor is on. Save these recovery codes now, for example in your password manager. Each works once if you lose your phone. They are not shown again.")}</small>
          <ul className="totpCodes">{recoveryCodes.map((item) => <li key={item}><code>{item}</code></li>)}</ul>
          <div className="totpActions">
            <button type="button" onClick={copyCodes}>{t("Copy")}</button>
            <button type="button" onClick={() => { setRecoveryCodes([]); reset(); }}>{t("I saved them")}</button>
          </div>
        </div>
      )}
      {(step === "disable" || step === "recovery") && (
        <form className="totpForm" onSubmit={step === "disable" ? turnOff : newCodes}>
          <small>{step === "disable" ? t("Enter your password and a current code (or a recovery code) to turn two-factor off.") : t("Enter your password and a current code (or a recovery code). The old recovery codes stop working.")}</small>
          <label><span>{t("Password")}</span><input type="password" value={password} autoComplete="current-password" maxLength={200} onChange={(event) => setPassword(event.target.value)} /></label>
          <label><span>{t("Code")}</span><input type="text" autoComplete="one-time-code" value={code} maxLength={12} onChange={(event) => setCode(event.target.value)} /></label>
          <div className="totpActions">
            <button type="submit" disabled={busy || !password || !code.trim()}>{step === "disable" ? t("Turn off") : t("Create new codes")}</button>
            <button type="button" disabled={busy} onClick={() => reset()}>{t("Cancel")}</button>
          </div>
        </form>
      )}
      {message && <small className={message.ok ? "" : "homeError"} role="status">{message.text}</small>}
    </div>
  );
}
