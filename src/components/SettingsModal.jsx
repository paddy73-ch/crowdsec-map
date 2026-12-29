import { useCallback, useRef, useState } from "react";
import { UpdateCheckButton } from "./UpdateCheckButton.jsx";
import { X } from "lucide-react";
import { APP_VERSION } from "../lib/constants.js";
import { HomeLocationSetting } from "./HomeLocationSetting.jsx";
import { PasskeySettings } from "./PasskeySettings.jsx";
import { AccountSettings } from "./AccountSettings.jsx";
import { TotpSettings } from "./TotpSettings.jsx";
import { UsersSettings } from "./UsersSettings.jsx";
import { DiagnosticsSettings } from "./DiagnosticsSettings.jsx";
import { McpSettings } from "./McpSettings.jsx";
import { BackupSettings } from "./BackupSettings.jsx";
import { NotifySettings } from "./NotifySettings.jsx";
import { ServerSettings } from "./ServerSettings.jsx";
import { UpdateBadge } from "./UpdateBadge.jsx";
import { UnsavedDialog } from "./UnsavedDialog.jsx";
import { LANGUAGES, readStoredLanguage, setLanguage, t } from "../i18n/index.js";

// Circular-arrows button: asks the server for a fresh release check (no 6 h cache).
export function SettingsModal({ ssoResult, auth, onAuthChanged, initialTab = "settings", updateStatus, updateChecking, onCheckUpdate, onOpenChangelog, hideInternal, setHideInternal, home, homeIsCustom, onHomeChange, onServerHomeSaved, onClose }) {
  const [tab, setTab] = useState(initialTab);
  // Unsaved changes of the open tab, reported by the forms that have a Save button.
  const unsaved = useRef(null);
  const [leaving, setLeaving] = useState(null);
  const onUnsaved = useCallback((pending) => { unsaved.current = pending; }, []);
  const leave = (action) => (unsaved.current ? setLeaving({ action, ...unsaved.current }) : action());
  const openTab = (next) => next !== tab && leave(() => setTab(next));
  const close = () => leave(onClose);
  const proceed = () => {
    unsaved.current = null;
    setLeaving(null);
    leaving.action();
  };
  const saveAndProceed = async () => {
    if (await leaving.save()) proceed();
    else setLeaving(null); // the form shows why it was not saved
  };
  return (
    <div className="modalBackdrop" role="presentation" onClick={close}>
      <section className="hiddenMenuModal settingsModal" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div>
            <h3 id="settings-title">{t("Settings")}</h3>
            <p>{t("Saved in this browser")}</p>
          </div>
          <button type="button" onClick={close} title={t("Close")} aria-label={t("Close")}>
            <X size={18} />
          </button>
        </header>
        <div className="hiddenMenuContent">
          <div className="settingsTabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "settings"} className={tab === "settings" ? "settingsTab settingsTabActive" : "settingsTab"} onClick={() => openTab("settings")}>{t("Settings")}</button>
            <button type="button" role="tab" aria-selected={tab === "diagnostics"} className={tab === "diagnostics" ? "settingsTab settingsTabActive" : "settingsTab"} onClick={() => openTab("diagnostics")}>{t("Diagnostics")}</button>
            <button type="button" role="tab" aria-selected={tab === "notify"} className={tab === "notify" ? "settingsTab settingsTabActive" : "settingsTab"} onClick={() => openTab("notify")}>{t("Notifications")}</button>
            <button type="button" role="tab" aria-selected={tab === "mcp"} className={tab === "mcp" ? "settingsTab settingsTabActive" : "settingsTab"} onClick={() => openTab("mcp")}>{t("AI access")}</button>
            {auth?.authEnabled && auth.role === "admin" && <button type="button" role="tab" aria-selected={tab === "users"} className={tab === "users" ? "settingsTab settingsTabActive" : "settingsTab"} onClick={() => openTab("users")}>{t("Users")}</button>}
            <button type="button" role="tab" aria-selected={tab === "backup"} className={tab === "backup" ? "settingsTab settingsTabActive" : "settingsTab"} onClick={() => openTab("backup")}>{t("Backup")}</button>
          </div>
          {tab === "settings" ? (
            <div className="settingsColumns">
              <div className="settingsRow settingsVersion">
                <span>{t("Version")} <button type="button" className="versionLink" onClick={onOpenChangelog} title={t("Show changelog")}>{APP_VERSION}</button></span>
                <UpdateBadge updateStatus={updateStatus} onClick={onOpenChangelog} size={14} showVersion />
                {updateStatus?.state === "current" && <small>{t("Up to date")}</small>}
                {updateStatus?.state === "unavailable" && <small>{t("Check unavailable")}</small>}
                <UpdateCheckButton className="settingsUpdateCheck" updateStatus={updateStatus} checking={updateChecking} onCheck={onCheckUpdate} size={15} />
              </div>
              <LanguageSetting />
              <label className="settingsRow">
                <input type="checkbox" checked={hideInternal} onChange={(event) => setHideInternal(event.target.checked)} />
                <span>
                  <strong>{t("Hide internal IPs")}</strong>
                  <small>{t("Excludes traffic from private and local addresses (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, IPv6 ::1, fc00::/7, fe80::/10) from Protection statistics and Live attacks.")}</small>
                </span>
              </label>
              <AccountSettings auth={auth} onAuthChanged={onAuthChanged} ssoResult={ssoResult} />
              <TotpSettings auth={auth} onAuthChanged={onAuthChanged} />
              <PasskeySettings />
              <HomeLocationSetting home={home} isCustom={homeIsCustom} onChange={onHomeChange} auth={auth} onServerHomeSaved={onServerHomeSaved} />
              <ServerSettings onUnsaved={onUnsaved} />
            </div>
          ) : tab === "notify" ? (
            <NotifySettings onUnsaved={onUnsaved} />
          ) : tab === "mcp" ? (
            <McpSettings />
          ) : tab === "users" ? (
            <UsersSettings auth={auth} />
          ) : tab === "backup" ? (
            <div className="settingsColumns"><BackupSettings /></div>
          ) : (
            <DiagnosticsSettings />
          )}
        </div>
        {leaving && <UnsavedDialog canSave={leaving.canSave} onSave={saveAndProceed} onDiscard={proceed} onStay={() => setLeaving(null)} />}
      </section>
    </div>
  );
}

function LanguageSetting() {
  return (
    <div className="settingsGroup">
      <strong>{t("Language")}</strong>
      <small>{t("Saved in this browser. The page reloads when you change it.")}</small>
      <div className="homeInputs">
        <label>
          <span>{t("Interface language")}</span>
          <select value={readStoredLanguage()} onChange={(event) => setLanguage(event.target.value)}>
            <option value="auto">{t("Automatic")}</option>
            {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}
