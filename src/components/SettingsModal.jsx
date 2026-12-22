import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { UpdateCheckButton } from "./UpdateCheckButton.jsx";
import { X } from "lucide-react";
import { geoEqualEarth, geoPath } from "d3-geo";
import { countries } from "../map/countries.js";
import { APP_VERSION } from "../lib/constants.js";
import { parseHomeInput } from "../lib/storage.js";
import { PasskeySettings } from "./PasskeySettings.jsx";
import { DiagnosticsSettings } from "./DiagnosticsSettings.jsx";
import { McpSettings } from "./McpSettings.jsx";
import { BackupSettings } from "./BackupSettings.jsx";
import { NotifySettings } from "./NotifySettings.jsx";
import { ServerSettings } from "./ServerSettings.jsx";
import { UpdateBadge } from "./UpdateBadge.jsx";
import { UnsavedDialog } from "./UnsavedDialog.jsx";

// Circular-arrows button: asks the server for a fresh release check (no 6 h cache).
export function SettingsModal({ updateStatus, updateChecking, onCheckUpdate, onOpenChangelog, hideInternal, setHideInternal, home, homeIsCustom, onHomeChange, onClose }) {
  const [tab, setTab] = useState("settings");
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
            <h3 id="settings-title">Settings</h3>
            <p>Saved in this browser</p>
          </div>
          <button type="button" onClick={close} title="Close" aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <div className="hiddenMenuContent">
          <div className="settingsTabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "settings"} className={tab === "settings" ? "settingsTab settingsTabActive" : "settingsTab"} onClick={() => openTab("settings")}>Settings</button>
            <button type="button" role="tab" aria-selected={tab === "diagnostics"} className={tab === "diagnostics" ? "settingsTab settingsTabActive" : "settingsTab"} onClick={() => openTab("diagnostics")}>Diagnostics</button>
            <button type="button" role="tab" aria-selected={tab === "notify"} className={tab === "notify" ? "settingsTab settingsTabActive" : "settingsTab"} onClick={() => openTab("notify")}>Notifications</button>
            <button type="button" role="tab" aria-selected={tab === "mcp"} className={tab === "mcp" ? "settingsTab settingsTabActive" : "settingsTab"} onClick={() => openTab("mcp")}>AI access</button>
            <button type="button" role="tab" aria-selected={tab === "backup"} className={tab === "backup" ? "settingsTab settingsTabActive" : "settingsTab"} onClick={() => openTab("backup")}>Backup</button>
          </div>
          {tab === "settings" ? (
            <div className="settingsColumns">
              <div className="settingsRow settingsVersion">
                <span>Version <button type="button" className="versionLink" onClick={onOpenChangelog} title="Show changelog">{APP_VERSION}</button></span>
                <UpdateBadge updateStatus={updateStatus} onClick={onOpenChangelog} size={14} showVersion />
                {updateStatus?.state === "current" && <small>Up to date</small>}
                {updateStatus?.state === "unavailable" && <small>Check unavailable</small>}
                <UpdateCheckButton className="settingsUpdateCheck" updateStatus={updateStatus} checking={updateChecking} onCheck={onCheckUpdate} size={15} />
              </div>
              <label className="settingsRow">
                <input type="checkbox" checked={hideInternal} onChange={(event) => setHideInternal(event.target.checked)} />
                <span>
                  <strong>Hide internal IPs</strong>
                  <small>Excludes traffic from private and local addresses (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, IPv6 ::1, fc00::/7, fe80::/10) from Protection statistics and Live attacks.</small>
                </span>
              </label>
              <PasskeySettings />
              <HomeLocationSetting home={home} isCustom={homeIsCustom} onChange={onHomeChange} />
              <ServerSettings onUnsaved={onUnsaved} />
            </div>
          ) : tab === "notify" ? (
            <NotifySettings onUnsaved={onUnsaved} />
          ) : tab === "mcp" ? (
            <McpSettings />
          ) : tab === "backup" ? (
            <div className="settingsNarrow"><BackupSettings /></div>
          ) : (
            <div className="settingsNarrow"><DiagnosticsSettings /></div>
          )}
        </div>
        {leaving && <UnsavedDialog canSave={leaving.canSave} onSave={saveAndProceed} onDiscard={proceed} onStay={() => setLeaving(null)} />}
      </section>
    </div>
  );
}

function HomeLocationSetting({ home, isCustom, onChange }) {
  const [lat, setLat] = useState(String(home.latitude));
  const [lon, setLon] = useState(String(home.longitude));
  const projection = useMemo(() => geoEqualEarth().fitSize([1120, 590], { type: "Sphere" }), []);
  const path = useMemo(() => geoPath(projection), [projection]);
  const parsed = parseHomeInput(lat, lon);
  const preview = parsed || home;
  const previewPoint = projection([preview.longitude, preview.latitude]);

  useEffect(() => {
    setLat(String(home.latitude));
    setLon(String(home.longitude));
  }, [home.latitude, home.longitude]);

  function pickOnMap(event) {
    const svg = event.currentTarget;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const coordinates = projection.invert([point.x, point.y]);
    if (!coordinates || !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1])) return;
    const next = { latitude: Number(coordinates[1].toFixed(4)), longitude: Number(coordinates[0].toFixed(4)) };
    setLat(String(next.latitude));
    setLon(String(next.longitude));
    onChange(next);
  }

  return (
    <div className="settingsGroup">
      <strong>Home location</strong>
      <small>Click the map or enter latitude / longitude. Saved in this browser; overrides HOME_LAT / HOME_LON.</small>
      <svg className="homePicker" viewBox="0 0 1120 590" role="img" aria-label="Click to set the home location" onClick={pickOnMap}>
        <path className="sphere" d={path({ type: "Sphere" })} />
        {countries.map((country, index) => <path key={`${country.id || "country"}-${index}`} className="country" d={path(country)} />)}
        {previewPoint && (
          <>
            <circle className="homeRing" cx={previewPoint[0]} cy={previewPoint[1]} r="11" />
            <circle className="homeDot" cx={previewPoint[0]} cy={previewPoint[1]} r="4" />
          </>
        )}
      </svg>
      <div className="homeInputs">
        <label><span>Latitude</span><input type="text" inputMode="decimal" value={lat} onChange={(event) => setLat(event.target.value)} aria-invalid={!parsed} /></label>
        <label><span>Longitude</span><input type="text" inputMode="decimal" value={lon} onChange={(event) => setLon(event.target.value)} aria-invalid={!parsed} /></label>
        <button type="button" disabled={!parsed} onClick={() => parsed && onChange(parsed)}>Apply</button>
        <button type="button" disabled={!isCustom} onClick={() => onChange(null)}>Reset</button>
      </div>
      {!parsed && <small className="homeError">Latitude must be -90..90 and longitude -180..180.</small>}
    </div>
  );
}
