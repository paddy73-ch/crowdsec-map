import { useCallback, useEffect, useState } from "react";
import { loadUsers, usersCall } from "../lib/actionFetch.js";
import { activeLocale, t, tp } from "../i18n/index.js";

const roleLabel = (role) => ({ viewer: t("Viewer"), operator: t("Operator"), admin: t("Admin") })[role] || role;

// Settings > Users: several logins with a role each (admins only).
export function UsersSettings({ auth }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [form, setForm] = useState({ name: "", password: "", role: "viewer" });
  const [resetting, setResetting] = useState(null);
  const [newPassword, setNewPassword] = useState("");
  const [deleting, setDeleting] = useState(null);
  const [resettingTotp, setResettingTotp] = useState(null);

  const refresh = useCallback(() => loadUsers().then((next) => { setData(next); setError(""); }).catch((loadError) => setError(loadError.message)), []);
  useEffect(() => { refresh(); }, [refresh]);

  const run = async (task, done) => {
    setBusy(true);
    setMessage(null);
    try {
      await task();
      setMessage({ ok: true, text: done });
      await refresh();
    } catch (taskError) {
      setMessage({ ok: false, text: taskError.message });
    } finally {
      setBusy(false);
    }
  };

  if (!auth?.authEnabled) {
    return <div className="settingsGroup"><strong>{t("Users")}</strong><small>{t("Users need a login. Set AUTH_USER and AUTH_PASSWORD (or AUTH_TOKEN) first, then add users here.")}</small></div>;
  }
  if (error && !data) return <div className="settingsGroup"><strong>{t("Users")}</strong><small className="homeError">{error}</small></div>;
  if (!data) return <div className="settingsGroup"><small>{t("Loading…")}</small></div>;

  const addUser = (event) => {
    event.preventDefault();
    run(async () => {
      await usersCall("/api/users", { body: { name: form.name.trim(), password: form.password, role: form.role } });
      setForm({ name: "", password: "", role: form.role });
    }, t("User added."));
  };

  return (
    <div className="settingsColumns usersColumns">
      <div className="settingsGroup usersRoles">
        <strong>{t("Roles")}</strong>
        <small><b>{t("Viewer")}</b>: {t("looks at everything, changes nothing.")}</small>
        <small><b>{t("Operator")}</b>: {t("also bans and unbans IPs and edits the allowlist.")}</small>
        <small><b>{t("Admin")}</b>: {t("also changes settings, AI access, backups and users, and updates the app.")}</small>
        <small>{t("The login from the env file is always an admin and cannot be removed here. Passkeys belong to the user who added them.")}</small>
        {data.sso && <small>{t("Single sign-on is on. Accounts that signed in through the provider appear here; their role comes from the provider's groups at every sign-in. Deleting one only signs them out: they can sign in again.")}</small>}
        {data.scope === "actions" && <small>{t("With AUTH_SCOPE=actions anyone can still look without logging in. Roles apply to the changes.")}</small>}
      </div>
      <div className="settingsGroup usersList">
        <strong>{t("Users")}</strong>
        <ul className="passkeyList usersTable">
          <li>
            <span>{data.builtin.name}<small> · {t("Admin")} · {t("login from the env file")}{data.builtin.totp ? ` · ${t("2FA")}` : ""}</small></span>
            {data.builtin.totp && (
              <span className="userActions">
                {resettingTotp === data.builtin.id ? (
                  <button type="button" className="danger" disabled={busy} onClick={() => run(async () => { await usersCall(`/api/users/${encodeURIComponent(data.builtin.id)}/totp`, { method: "DELETE" }); setResettingTotp(null); }, t("Two-factor is off."))}>{t("Turn off 2FA?")}</button>
                ) : (
                  <button type="button" disabled={busy} onClick={() => setResettingTotp(data.builtin.id)}>{t("Reset 2FA")}</button>
                )}
              </span>
            )}
          </li>
          {data.users.map((user) => (
            <li key={user.id} className="userRow">
              <span>{user.name}<small> · {user.sso ? `${t("Single sign-on")} · ${roleLabel(user.role)} · ` : ""}{new Date(user.createdAt).toLocaleDateString(activeLocale())}{user.passkeys ? ` · ${tp("{count} passkey", "{count} passkeys", user.passkeys)}` : ""}{user.totp ? ` · ${t("2FA")}` : ""}</small></span>
              <span className="userActions">
                {!user.sso && <select value={user.role} disabled={busy} aria-label={t("Role of {name}", { name: user.name })} onChange={(event) => run(() => usersCall(`/api/users/${encodeURIComponent(user.id)}`, { body: { role: event.target.value } }), t("Role changed."))}>
                  {data.roles.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
                </select>}
                {!user.sso && <button type="button" disabled={busy} onClick={() => { setResetting(resetting === user.id ? null : user.id); setNewPassword(""); setDeleting(null); }}>{t("New password")}</button>}
                {user.totp && (resettingTotp === user.id ? (
                  <button type="button" className="danger" disabled={busy} onClick={() => run(async () => { await usersCall(`/api/users/${encodeURIComponent(user.id)}/totp`, { method: "DELETE" }); setResettingTotp(null); }, t("Two-factor is off."))}>{t("Turn off 2FA?")}</button>
                ) : (
                  <button type="button" disabled={busy} onClick={() => setResettingTotp(user.id)}>{t("Reset 2FA")}</button>
                ))}
                {deleting === user.id ? (
                  <button type="button" className="danger" disabled={busy} onClick={() => run(async () => { await usersCall(`/api/users/${encodeURIComponent(user.id)}`, { method: "DELETE" }); setDeleting(null); }, t("User deleted."))}>{t("Delete?")}</button>
                ) : (
                  <button type="button" disabled={busy} onClick={() => { setDeleting(user.id); setResetting(null); }}>{t("Delete")}</button>
                )}
              </span>
              {resetting === user.id && (
                <form className="homeInputs userResetForm" onSubmit={(event) => { event.preventDefault(); run(async () => { await usersCall(`/api/users/${encodeURIComponent(user.id)}`, { body: { password: newPassword } }); setResetting(null); setNewPassword(""); }, t("Password changed. The user is signed out everywhere.")); }}>
                  <label><span>{t("New password")}</span><input type="password" value={newPassword} autoComplete="new-password" minLength={data.minPasswordLength} maxLength={200} onChange={(event) => setNewPassword(event.target.value)} /></label>
                  <button type="submit" disabled={busy || newPassword.length < data.minPasswordLength}>{t("Save")}</button>
                </form>
              )}
            </li>
          ))}
        </ul>
        {data.users.length === 0 && <small>{t("No users yet. Add one below.")}</small>}
      </div>
      <form className="settingsGroup usersAdd" onSubmit={addUser}>
        <strong>{t("Add user")}</strong>
        <small>{t("At least {count} characters for the password.", { count: data.minPasswordLength })}</small>
        <div className="homeInputs userForm">
          <label><span>{t("User name")}</span><input type="text" value={form.name} maxLength={40} autoComplete="off" onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label><span>{t("Password")}</span><input type="password" value={form.password} maxLength={200} autoComplete="new-password" onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
          <label><span>{t("Role")}</span>
            <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
              {data.roles.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
            </select>
          </label>
          <button type="submit" disabled={busy || !form.name.trim() || form.password.length < data.minPasswordLength || data.users.length >= data.maxUsers}>{t("Add user")}</button>
        </div>
      </form>
      {message && <small className={message.ok ? "usersMessage" : "usersMessage homeError"} role="status">{message.text}</small>}
    </div>
  );
}
