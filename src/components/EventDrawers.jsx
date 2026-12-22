import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, X } from "lucide-react";
import { ScenarioLink } from "./ScenarioLink.jsx";
import { getEventStatus, groupEventSources, readableScenario } from "../lib/events.js";
import { formatRelativeTime } from "../lib/format.js";
import { actionFetch } from "../lib/actionFetch.js";

// Swipe-to-dismiss for side drawers: follows the pointer 1:1, projects the release
// velocity to decide between closing and springing back, and can be grabbed mid-flight.
function useDrawerGesture(onClose) {
  const ref = useRef(null);
  const closingRef = useRef(false);
  const dragRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const currentX = (node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).m41;
  const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const finishClose = useCallback(() => {
    if (closingRef.current) onCloseRef.current();
  }, []);

  const animateTo = useCallback((x, kind) => {
    const node = ref.current;
    if (!node) return;
    node.style.transition = kind === "exit"
      ? "transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 260ms linear"
      : "transform 520ms var(--spring-bounce)";
    node.style.transform = `translateX(${x}px)`;
    if (kind === "exit") node.style.opacity = "0";
  }, []);

  const requestClose = useCallback(() => {
    const node = ref.current;
    if (!node || closingRef.current) return;
    if (reducedMotion()) { onCloseRef.current(); return; }
    closingRef.current = true;
    node.style.animation = "none";
    animateTo(node.offsetWidth, "exit");
  }, [animateTo]);

  const onTransitionEnd = useCallback((event) => {
    if (event.target === ref.current && event.propertyName === "transform") finishClose();
  }, [finishClose]);

  const onPointerDown = useCallback((event) => {
    const node = ref.current;
    if (!node || event.button > 0 || event.target.closest("button, a, input, select, textarea")) return;
    // Grab the drawer wherever it currently is, even mid-animation (presentation value).
    const x = Math.max(0, currentX(node));
    node.style.animation = "none";
    node.style.transition = "none";
    node.style.transform = `translateX(${x}px)`;
    node.style.opacity = "";
    closingRef.current = false;
    dragRef.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY, origin: x, active: false, samples: [{ x: event.clientX, t: event.timeStamp }] };
  }, []);

  const onPointerMove = useCallback((event) => {
    const drag = dragRef.current;
    const node = ref.current;
    if (!drag || drag.id !== event.pointerId || !node) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.active) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dy) > Math.abs(dx)) { dragRef.current = null; return; }
      drag.active = true;
      node.setPointerCapture(event.pointerId);
    }
    drag.samples.push({ x: event.clientX, t: event.timeStamp });
    if (drag.samples.length > 6) drag.samples.shift();
    const next = drag.origin + dx;
    // Resist (rubber-band) when pulled past the open position to the left.
    const x = next >= 0 ? next : -(1 - 1 / (1 + (-next * 0.55) / 120)) * 120;
    node.style.transform = `translateX(${x}px)`;
  }, []);

  const endDrag = useCallback((event) => {
    const drag = dragRef.current;
    const node = ref.current;
    if (!drag || drag.id !== event.pointerId || !node) return;
    dragRef.current = null;
    if (!drag.active) { animateTo(drag.origin, "settle"); return; }
    const first = drag.samples[0];
    const last = drag.samples[drag.samples.length - 1];
    const velocity = last.t > first.t ? ((last.x - first.x) / (last.t - first.t)) * 1000 : 0; // px/s
    const projected = currentX(node) + (velocity / 1000) * 0.998 / (1 - 0.998);
    if (projected > node.offsetWidth * 0.5) {
      closingRef.current = true;
      animateTo(node.offsetWidth, "exit");
    } else {
      animateTo(0, "settle");
    }
  }, [animateTo]);

  return {
    ref,
    requestClose,
    handlers: { onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag, onTransitionEnd }
  };
}

const DURATION_LABELS = { permanent: "Permanent", "15m": "15 minutes", "1h": "1 hour", "24h": "24 hours" };

export function EventDetailDrawer({ event, activeBans, bansKnown, endedBans, actions, onClose, onInvestigate }) {
  const drawer = useDrawerGesture(onClose);
  const closeDrawer = drawer.requestClose;
  const ban = activeBans.find((item) => (item.ip || item.value) === event.ip);
  const status = getEventStatus(event, new Set(activeBans.map((item) => item.ip || item.value).filter(Boolean)), bansKnown, endedBans);
  useEffect(() => {
    const closeOnEscape = (keyboardEvent) => keyboardEvent.key === "Escape" && closeDrawer();
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [closeDrawer]);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [duration, setDuration] = useState("permanent");
  useEffect(() => { setPending(null); setResult(null); setDuration("permanent"); }, [event.ip]);
  const runAction = async (kind) => {
    setBusy(true);
    setResult(null);
    try {
      const response = await actionFetch(`/api/actions/${kind}`, { body: kind === "allowlist" ? { ip: event.ip, duration } : { ip: event.ip } });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setResult({ ok: true, text: kind === "allowlist" ? (duration === "permanent" ? "IP added to the allowlist and decisions removed." : `IP allowlisted for ${DURATION_LABELS[duration]} and decisions removed.`) : "Decisions deleted." });
      actions.onDone?.();
    } catch (error) {
      setResult({ ok: false, text: error.message });
    } finally {
      setBusy(false);
      setPending(null);
    }
  };
  const confirmText = {
    "delete-decision": `Delete all CrowdSec decisions for ${event.ip}? The IP can be banned again if it keeps attacking.`,
    allowlist: `Add ${event.ip} to the CrowdSec allowlist and remove its decisions? ${duration === "permanent" ? "It will no longer be banned." : `It will not be banned for ${DURATION_LABELS[duration]}, then CrowdSec removes it from the list.`}`
  };
  return (
    <aside className="eventDrawer" ref={drawer.ref} {...drawer.handlers} aria-label={`Event details for ${event.ip}`}>
      <header><div><span>Selected event</span><h3>{event.ip}</h3><p>{event.country || "Unknown location"}{event.city ? ` · ${event.city}` : ""}</p></div><button type="button" onClick={closeDrawer} aria-label="Close event details"><X size={18} /></button></header>
      <div className="eventDrawerStatus"><span className={`eventStatus ${status.key}`}>{status.label}</span><time>{formatRelativeTime(event.createdAt)}</time></div>
      <dl><div><dt>Scenario</dt><dd><ScenarioLink value={event.scenario}>{readableScenario(event.scenario)}</ScenarioLink></dd></div><div><dt>Attempts</dt><dd>{event.count || 1}</dd></div><div><dt>Country</dt><dd>{event.country || "Unknown"}</dd></div><div><dt>ASN / provider</dt><dd>{event.asn || event.asName || "Not available"}</dd></div><div><dt>Decision</dt><dd>{ban?.type || event.decisionType || "observe"}</dd></div><div><dt>Detected</dt><dd>{new Date(event.createdAt).toLocaleString()}</dd></div></dl>
      {event.succeededCount > 0 && <div className="eventSucceeded" role="note">
        <strong>Possibly successful: {event.succeededCount} request{event.succeededCount === 1 ? "" : "s"} answered with 2xx</strong>
        <ul>{event.succeeded.map((request, index) => <li key={index}><code>{request.status} {request.method || "GET"} {request.host}{request.path}</code></li>)}</ul>
        {event.succeededCount > event.succeeded.length && <span>… and {event.succeededCount - event.succeeded.length} more (MCP get_alerts lists them all)</span>}
        <span>Check whether the target really sent content for this path.</span>
      </div>}
      {actions && (
        <div className="eventActions">
          {actions.demo && <small className="passkeyNotice" role="note">Demo: this is only simulated. Decisions and allowlist entries change in this browser only; nothing is sent to CrowdSec.</small>}
          {result && <p className={`eventActionResult ${result.ok ? "ok" : "error"}`} role="status">{result.text}</p>}
          {pending ? (
            <div className="eventActionConfirm">
              <p>{confirmText[pending]}</p>
              {pending === "allowlist" && (
                <label className="allowlistDuration">
                  <span>Duration</span>
                  <select value={duration} disabled={busy} onChange={(changeEvent) => setDuration(changeEvent.target.value)}>
                    {Object.entries(DURATION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              )}
              <div>
                <button type="button" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
                <button type="button" className="danger" disabled={busy} onClick={() => runAction(pending)}>{busy ? "Working…" : "Confirm"}</button>
              </div>
            </div>
          ) : (
            <div className="eventActionButtons">
              <button type="button" onClick={() => { setResult(null); setPending("delete-decision"); }}>Delete decision</button>
              {actions.allowlist && <button type="button" onClick={() => { setResult(null); setPending("allowlist"); }}>Add to allowlist</button>}
            </div>
          )}
        </div>
      )}
      <button type="button" className="investigateEvent" onClick={() => onInvestigate(event.ip)}>Investigate IP <ArrowUpRight size={16} /></button>
    </aside>
  );
}

export function EventCollectionDrawer({ detail, activeBans, onClose, onInvestigate }) {
  const drawer = useDrawerGesture(onClose);
  const closeDrawer = drawer.requestClose;
  const banned = useMemo(() => new Set(activeBans.map((item) => item.ip || item.value).filter(Boolean)), [activeBans]);
  const sources = useMemo(() => groupEventSources(detail.attacks), [detail.attacks]);
  useEffect(() => {
    const closeOnEscape = (event) => event.key === "Escape" && closeDrawer();
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [closeDrawer]);
  return (
    <aside className="eventDrawer collectionDrawer" ref={drawer.ref} {...drawer.handlers} aria-label={detail.title}>
      <header><div><span>Event drill-down</span><h3>{detail.title}</h3><p>{detail.subtitle}</p></div><button type="button" onClick={closeDrawer} aria-label="Close event details"><X size={18} /></button></header>
      <div className="collectionSummary"><span><strong>{sources.length}</strong> source IPs</span><span><strong>{new Set(detail.attacks.map((item) => item.asn || item.asName).filter(Boolean)).size}</strong> ASNs</span><span><strong>{new Set(detail.attacks.map((item) => item.scenario).filter(Boolean)).size}</strong> scenarios</span></div>
      <div className="collectionSources">
        {sources.map((source) => <article key={source.ip}><div><strong>{source.ip}</strong><span>{source.country || "Unknown"} · {source.asn || "ASN unavailable"}</span><small>{source.scenarios.join(" · ")}</small></div><div><span className={`eventStatus ${banned.has(source.ip) ? "blocked" : "observed"}`}>{banned.has(source.ip) ? "Blocked" : `${source.attempts} attempts`}</span><button type="button" onClick={() => onInvestigate(source.ip)}>Investigate IP <ArrowUpRight size={14} /></button></div></article>)}
      </div>
    </aside>
  );
}
