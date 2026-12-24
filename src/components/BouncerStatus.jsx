import { useState } from "react";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { t } from "../i18n/index.js";

export function formatPullAge(seconds) {
  if (seconds === null || seconds === undefined) return "never";
  if (seconds < 60) return t("{seconds}s ago", { seconds });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t("{minutes}m ago", { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return t("{hours}h {value}m ago", { hours, value: String(minutes % 60).padStart(2, "0") });
  return t("{value}d ago", { value: Math.floor(hours / 24) });
}

const STATUS_LABEL = { ok: "OK", stale: t("No pull"), never: t("Never pulled"), revoked: t("Revoked"), idle: t("On demand") };

function problemText(item, staleMinutes) {
  if (item.status === "stale") return t("{name}: last pull {value} (limit {staleMinutes} min)", { name: item.name, value: formatPullAge(item.ageSeconds), staleMinutes });
  if (item.status === "never") return t("{name}: has never pulled decisions", { name: item.name });
  return t("{name}: revoked", { name: item.name });
}

// Red banner on the live view when a bouncer has stopped pulling.
export function BouncerBanner({ bouncers }) {
  if (!bouncers?.available) return null;
  const problems = bouncers.bouncers.filter((item) => item.status === "stale" || item.status === "never");
  if (!problems.length) return null;
  return (
    <div className="dataBanner dataBannerError" role="alert">
      <strong>{problems.length === 1 ? t("A bouncer is not pulling decisions.") : t("{length} bouncers are not pulling decisions.", { length: problems.length })}</strong>{" "}{t("Blocked IPs may not be enforced.")} {problems.map((item) => problemText(item, bouncers.staleMinutes)).join("; ")}.
    </div>
  );
}

// "On demand" label with a short explanation. Opens on hover, keyboard focus and tap
// (the button toggles it), stays open while the link inside is reached, Escape closes it.
function OnDemandTip({ onOpenDiagnostics }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={`onDemand${open ? " onDemandOpen" : ""}`} onKeyDown={(event) => event.key === "Escape" && setOpen(false)}>
      <button type="button" className="onDemandLabel infoIcon" aria-label={t("On demand")} aria-expanded={open} aria-describedby="onDemandTip" onClick={() => setOpen((value) => !value)}>i</button>
      <span id="onDemandTip" role="tooltip" className="onDemandTip">
        {t("This is not a fault: it is crowdsec-map's own key and it works. The map only reads decisions with it and does not enforce bans, so it is not checked for pulling. Older crowdsec-map@<ip> entries are leftovers of earlier containers; the app removes them after a start, or you can remove them in Diagnostics.")}
        {onOpenDiagnostics && <button type="button" className="onDemandLink" onClick={() => { setOpen(false); onOpenDiagnostics(); }}>{t("Open Diagnostics")}</button>}
      </span>
    </span>
  );
}

const APPSEC_DETAIL = {
  ok: (appsec) => t("AppSec works: {processed} requests processed, {blocked} blocked since CrowdSec started.", { processed: appsec.processed, blocked: appsec.blocked }),
  warn: () => t("AppSec has not processed any request since CrowdSec started: it may not be loaded, or the proxy does not ask it yet."),
  error: () => t("The AppSec metrics cannot be read (cscli metrics failed). Is the Prometheus metrics endpoint of CrowdSec on?")
};
const appsecDetail = (appsec) => (APPSEC_DETAIL[appsec.state] || (() => ""))(appsec);

// "i" for a key that only talks to the AppSec component and never pulls decisions (BOUNCER_IGNORE).
// Same hover, focus and tap behaviour as the "On demand" tip.
function AppsecTip({ appsec }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={`onDemand${open ? " onDemandOpen" : ""}`} onKeyDown={(event) => event.key === "Escape" && setOpen(false)}>
      <button type="button" className="onDemandLabel infoIcon" aria-expanded={open} aria-describedby="appsecTip" aria-label={t("AppSec-only key")} onClick={() => setOpen((value) => !value)}>i</button>
      <span id="appsecTip" role="tooltip" className="onDemandTip">{t("AppSec-only key: it has never pulled decisions and its name matches BOUNCER_IGNORE, so it raises no warning. If it ever pulls and then stops, it is flagged.")}
        {appsec && <><br />{appsecDetail(appsec)}</>}
      </span>
    </span>
  );
}

// Compact list like `cscli bouncers list`. Renders nothing while the status is unknown or unavailable.
export function BouncerCard({ bouncers, onOpenDiagnostics }) {
  if (!bouncers?.available) return null;
  const items = bouncers.bouncers.filter((item) => !item.leftover);
  const hidden = bouncers.bouncers.length - items.length;
  const problems = items.filter((item) => item.status === "stale" || item.status === "never").length;
  return (
    <div className={`bouncerCard${problems ? " bouncerCardWarn" : ""}`}>
      <div className="bouncerHead">
        {problems ? <AlertTriangle size={16} /> : <ShieldCheck size={16} />}
        <strong>{t("Bouncers")}</strong>
        <span>{items.length ? (problems ? t("{problems} not pulling", { problems }) : t("all pulling")) : t("none registered")}</span>
      </div>
      {items.length === 0 && <p className="bouncerEmpty">{t("No bouncer is registered, so nothing enforces the decisions.")}</p>}
      <ul>
        {items.map((item) => (
          <li key={item.name} className={`bouncer bouncer--${item.status}${item.status === "appsec" && bouncers.appsec ? ` bouncer--appsec-${bouncers.appsec.state}` : ""}`} title={[item.type, item.version, item.ip].filter(Boolean).join(" · ")}>
            <span className="bouncerDot" aria-hidden="true" />
            <span className="bouncerName">{item.name}</span>
            <span className="bouncerMeta">{[item.type.replace(/^crowdsec-/, ""), item.version].filter(Boolean).join(" ")}</span>
            <span className="bouncerPull">{item.status === "idle" ? <OnDemandTip onOpenDiagnostics={onOpenDiagnostics} /> : item.status === "appsec" ? <AppsecTip appsec={bouncers.appsec} /> : STATUS_LABEL[item.status] === "OK" ? formatPullAge(item.ageSeconds) : `${STATUS_LABEL[item.status]}${item.status === "stale" ? ` · ${formatPullAge(item.ageSeconds)}` : ""}`}</span>
          </li>
        ))}
      </ul>
      {hidden > 0 && <p className="bouncerEmpty">{hidden === 1 ? t("1 old crowdsec-map entry is hidden.") : t("{hidden} old crowdsec-map entries are hidden.", { hidden })} {onOpenDiagnostics && <button type="button" className="onDemandLink bouncerHiddenLink" onClick={onOpenDiagnostics}>{t("Open Diagnostics")}</button>}</p>}
    </div>
  );
}
