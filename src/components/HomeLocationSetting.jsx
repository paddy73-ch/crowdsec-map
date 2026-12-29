import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Crosshair, Globe, LocateFixed, Minus, Plus } from "lucide-react";
import { geoEqualEarth, geoPath } from "d3-geo";
import { countries } from "../map/countries.js";
import { parseHomeInput } from "../lib/storage.js";
import { actionFetch } from "../lib/actionFetch.js";
import { t } from "../i18n/index.js";

const WIDTH = 1120;
const HEIGHT = 590;
const MAX_ZOOM = 4000;
const TAP_PIXELS = 6;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
// The map may not leave the frame: at zoom k the offset runs from (1 - k) * size to 0.
const limit = (view) => ({ k: view.k, x: clamp(view.x, WIDTH * (1 - view.k), 0), y: clamp(view.y, HEIGHT * (1 - view.k), 0) });
const round = (value, digits) => Number(value.toFixed(digits));

// Zooming around a point (in map units) keeps that point where it is.
function zoomAt(view, point, factor) {
  const k = clamp(view.k * factor, 1, MAX_ZOOM);
  return limit({ k, x: point.x - ((point.x - view.x) * k) / view.k, y: point.y - ((point.y - view.y) * k) / view.k });
}

function geolocationProblem(error) {
  if (!error) return t("Your browser cannot tell the position.");
  if (error.code === 1) return t("Location access was refused. Allow it for this site in the browser settings, or type the coordinates.");
  if (error.code === 3) return t("Finding the position took too long. Try again with GPS switched on.");
  return t("The device could not work out its position.");
}

// Settings > Home location: a map that zooms and pans, the pin that can be dragged, the position of the
// device, and two places to keep the result: this browser or the server (all devices, admin only).
export function HomeLocationSetting({ home, isCustom, onChange, auth, onServerHomeSaved }) {
  const [lat, setLat] = useState(String(home.latitude));
  const [lon, setLon] = useState(String(home.longitude));
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const [server, setServer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [accuracy, setAccuracy] = useState(null);
  const svgRef = useRef(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const projection = useMemo(() => geoEqualEarth().fitSize([WIDTH, HEIGHT], { type: "Sphere" }), []);
  const path = useMemo(() => geoPath(projection), [projection]);
  const parsed = parseHomeInput(lat, lon);
  const preview = parsed || home;
  const previewPoint = projection([preview.longitude, preview.latitude]);
  const loginMissing = auth ? !auth.authEnabled : false;

  useEffect(() => {
    setLat(String(home.latitude));
    setLon(String(home.longitude));
  }, [home.latitude, home.longitude]);

  const loadServer = useCallback(() => {
    fetch("/api/settings/app").then((response) => response.json()).then((payload) => setServer({ demoMode: payload.demoMode, ...(payload.settings || []).find((item) => item.key === "home") })).catch(() => setServer(null));
  }, []);
  useEffect(loadServer, [loadServer]);

  // The pin in map units, for zooming to it.
  const focus = useCallback((position, k) => {
    const point = projection([position.longitude, position.latitude]);
    if (!point) return;
    setView(limit({ k, x: WIDTH / 2 - point[0] * k, y: HEIGHT / 2 - point[1] * k }));
  }, [projection]);

  const toMap = (event) => {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  };
  // Map units of the zoomed picture to a position; null outside the globe.
  const toPosition = (point) => {
    const current = viewRef.current;
    const coordinates = projection.invert([(point.x - current.x) / current.k, (point.y - current.y) / current.k]);
    if (!coordinates || !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1])) return null;
    if (Math.abs(coordinates[1]) > 90 || Math.abs(coordinates[0]) > 180) return null;
    return { latitude: round(coordinates[1], 5), longitude: round(coordinates[0], 5) };
  };
  const place = (position) => {
    if (!position) return;
    setLat(String(position.latitude));
    setLon(String(position.longitude));
    setAccuracy(null);
  };

  // Mouse wheel zooms around the pointer. React registers wheel listeners as passive, so this one is added by hand.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      setView((current) => zoomAt(current, point, Math.exp(-event.deltaY * 0.0018)));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  const startPan = (event, point, onPin) => {
    gesture.current = { type: "pan", client: { x: event.clientX, y: event.clientY }, start: point, view: viewRef.current, moved: false, onPin };
  };
  const onPointerDown = (event) => {
    const point = toMap(event);
    if (!point) return;
    svgRef.current.setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, { point, client: { x: event.clientX, y: event.clientY } });
    if (pointers.current.size === 1) {
      startPan(event, point, Boolean(event.target.closest?.("[data-pin]")));
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()].map((item) => item.point);
      gesture.current = { type: "pinch", distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view: viewRef.current };
    }
  };
  const onPointerMove = (event) => {
    const entry = pointers.current.get(event.pointerId);
    const current = gesture.current;
    if (!entry || !current) return;
    const point = toMap(event);
    if (!point) return;
    pointers.current.set(event.pointerId, { point, client: { x: event.clientX, y: event.clientY } });
    if (current.type === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()].map((item) => item.point);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const k = clamp(current.view.k * (Math.hypot(a.x - b.x, a.y - b.y) / current.distance), 1, MAX_ZOOM);
      const worldX = (current.mid.x - current.view.x) / current.view.k;
      const worldY = (current.mid.y - current.view.y) / current.view.k;
      setView(limit({ k, x: mid.x - worldX * k, y: mid.y - worldY * k }));
      return;
    }
    if (current.type !== "pan") return;
    if (!current.moved && Math.hypot(event.clientX - current.client.x, event.clientY - current.client.y) > TAP_PIXELS) current.moved = true;
    if (!current.moved) return;
    if (current.onPin) place(toPosition(point));
    else setView(limit({ k: current.view.k, x: current.view.x + point.x - current.start.x, y: current.view.y + point.y - current.start.y }));
  };
  const onPointerUp = (event) => {
    const current = gesture.current;
    const point = pointers.current.get(event.pointerId)?.point;
    pointers.current.delete(event.pointerId);
    if (current?.type === "pan" && !current.moved && point && event.type === "pointerup") place(toPosition(point));
    // A pinch that ends with one finger left goes on as a pan without placing the pin.
    if (pointers.current.size === 1) {
      const [rest] = [...pointers.current.values()];
      startPan({ clientX: rest.client.x, clientY: rest.client.y }, rest.point, false);
      gesture.current.moved = true;
    } else if (!pointers.current.size) gesture.current = null;
  };

  const zoomBy = (factor) => setView((current) => zoomAt(current, { x: WIDTH / 2, y: HEIGHT / 2 }, factor));

  const locate = () => {
    setMessage(null);
    if (!window.isSecureContext || !navigator.geolocation) {
      setMessage({ ok: false, text: t("The browser only shares its position on https pages (or localhost). Open the map through its https address, or type the coordinates.") });
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (result) => {
        setBusy(false);
        const position = { latitude: round(result.coords.latitude, 6), longitude: round(result.coords.longitude, 6) };
        setLat(String(position.latitude));
        setLon(String(position.longitude));
        setAccuracy(Number.isFinite(result.coords.accuracy) ? Math.round(result.coords.accuracy) : null);
        focus(position, 64);
        setMessage({ ok: true, text: t("Position found. Press one of the save buttons to keep it.") });
      },
      (error) => {
        setBusy(false);
        setMessage({ ok: false, text: geolocationProblem(error) });
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  const saveServer = async (value) => {
    setBusy(true);
    setMessage(null);
    try {
      const response = await actionFetch("/api/settings/app", { body: { settings: { home: value } } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      loadServer();
      onServerHomeSaved?.();
      setMessage({ ok: true, text: value ? t("Saved for all devices.") : t("Server value removed.") });
    } catch (error) {
      setMessage({ ok: false, text: error.message });
    } finally {
      setBusy(false);
    }
  };

  // Accuracy circle of the position of the device, in map units.
  const accuracyRadius = useMemo(() => {
    if (!accuracy || !parsed) return 0;
    const north = projection([parsed.longitude, Math.min(90, parsed.latitude + accuracy / 111320)]);
    const here = projection([parsed.longitude, parsed.latitude]);
    return north && here ? Math.hypot(north[0] - here[0], north[1] - here[1]) : 0;
  }, [accuracy, parsed, projection]);

  const source = isCustom ? t("this browser")
    : server?.value && server.overridden ? t("the server (all devices)")
      : server?.value ? t("HOME_LAT / HOME_LON")
        : t("the built-in default");
  const serverBlocked = busy || !parsed || loginMissing || server?.demoMode;

  return (
    <div className="settingsGroup">
      <strong>{t("Home location")}</strong>
      <small>{t("Zoom the map, tap the place and drag the pin, or use your device's position. The position is stored exactly as you set it, and everyone who can open the map sees it.")}</small>
      <div className="homePickerWrap">
        <svg ref={svgRef} className="homePicker" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={t("Map to set the home location")} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
            <path className="sphere" d={path({ type: "Sphere" })} />
            {countries.map((country, index) => <path key={`${country.id || "country"}-${index}`} className="country" d={path(country)} />)}
            {previewPoint && (
              <>
                {accuracyRadius > 0 && <circle className="homeAccuracy" cx={previewPoint[0]} cy={previewPoint[1]} r={accuracyRadius} />}
                <circle className="homeRing" data-pin cx={previewPoint[0]} cy={previewPoint[1]} r={11 / view.k} />
                <circle className="homeDot" data-pin cx={previewPoint[0]} cy={previewPoint[1]} r={4 / view.k} />
              </>
            )}
          </g>
        </svg>
        <div className="homeZoom">
          <button type="button" onClick={() => zoomBy(2)} title={t("Zoom in")} aria-label={t("Zoom in")}><Plus size={16} /></button>
          <button type="button" onClick={() => zoomBy(0.5)} title={t("Zoom out")} aria-label={t("Zoom out")}><Minus size={16} /></button>
          <button type="button" onClick={() => focus(preview, Math.max(view.k, 32))} title={t("Zoom to the pin")} aria-label={t("Zoom to the pin")}><Crosshair size={16} /></button>
          <button type="button" onClick={() => setView({ k: 1, x: 0, y: 0 })} title={t("Whole world")} aria-label={t("Whole world")}><Globe size={16} /></button>
        </div>
      </div>
      <small>{t("The map shows country borders only. For an exact spot use \"My location\" or type the coordinates.")}</small>
      <div className="homeInputs homeLocationInputs">
        <label><span>{t("Latitude")}</span><input type="text" inputMode="decimal" value={lat} onChange={(event) => { setLat(event.target.value); setAccuracy(null); }} aria-invalid={!parsed} /></label>
        <label><span>{t("Longitude")}</span><input type="text" inputMode="decimal" value={lon} onChange={(event) => { setLon(event.target.value); setAccuracy(null); }} aria-invalid={!parsed} /></label>
      </div>
      {!parsed && <small className="homeError">{t("Latitude must be -90..90 and longitude -180..180.")}</small>}
      {accuracy !== null && <small>{t("The device reports the position to about {meters} m.", { meters: accuracy })}</small>}
      <div className="homeActions">
        <button type="button" disabled={busy} onClick={locate}><LocateFixed size={15} /> {t("My location")}</button>
        <button type="button" disabled={!parsed} onClick={() => parsed && onChange(parsed)}>{t("Use in this browser")}</button>
        <button type="button" disabled={serverBlocked} onClick={() => parsed && saveServer(parsed)}>{t("Save for all devices")}</button>
      </div>
      <div className="homeActions">
        <button type="button" className="secondaryButton" disabled={!isCustom} onClick={() => onChange(null)}>{t("Remove browser value")}</button>
        <button type="button" className="secondaryButton" disabled={busy || loginMissing || !server?.overridden} onClick={() => saveServer(null)}>{t("Remove server value")}</button>
      </div>
      <small>{t("In use here: {source}. Order: this browser, then the server value, then HOME_LAT / HOME_LON, then the built-in default. Saving for all devices needs an admin login.", { source })}</small>
      {loginMissing && <small className="passkeyNotice" role="note">{t("Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first. Changing server settings needs a login.")}</small>}
      {message && <small className={message.ok ? "notifyOk" : "homeError"} role="status">{message.text}</small>}
    </div>
  );
}
