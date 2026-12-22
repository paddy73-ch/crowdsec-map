import { AlertTriangle, ShieldCheck } from "lucide-react";

export function formatPullAge(seconds) {
  if (seconds === null || seconds === undefined) return "never";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${String(minutes % 60).padStart(2, "0")}m ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

const STATUS_LABEL = { ok: "OK", stale: "No pull", never: "Never pulled", revoked: "Revoked", idle: "On demand" };

function problemText(item, staleMinutes) {
  if (item.status === "stale") return `${item.name}: last pull ${formatPullAge(item.ageSeconds)} (limit ${staleMinutes} min)`;
  if (item.status === "never") return `${item.name}: has never pulled decisions`;
  return `${item.name}: revoked`;
}

// Red banner on the live view when a bouncer has stopped pulling.
export function BouncerBanner({ bouncers }) {
  if (!bouncers?.available) return null;
  const problems = bouncers.bouncers.filter((item) => item.status === "stale" || item.status === "never");
  if (!problems.length) return null;
  return (
    <div className="dataBanner dataBannerError" role="alert">
      <strong>{problems.length === 1 ? "A bouncer is not pulling decisions." : `${problems.length} bouncers are not pulling decisions.`}</strong>{" "}
      Blocked IPs may not be enforced. {problems.map((item) => problemText(item, bouncers.staleMinutes)).join("; ")}.
    </div>
  );
}

// Compact list like `cscli bouncers list`. Renders nothing while the status is unknown or unavailable.
export function BouncerCard({ bouncers }) {
  if (!bouncers?.available) return null;
  const all = bouncers.bouncers;
  const items = all.filter((item) => !item.old);
  const hidden = all.length - items.length;
  const problems = items.filter((item) => item.status === "stale" || item.status === "never").length;
  return (
    <div className={`bouncerCard${problems ? " bouncerCardWarn" : ""}`}>
      <div className="bouncerHead">
        {problems ? <AlertTriangle size={16} /> : <ShieldCheck size={16} />}
        <strong>Bouncers</strong>
        <span>{items.length ? (problems ? `${problems} not pulling` : "all pulling") : "none registered"}</span>
      </div>
      {items.length === 0 && <p className="bouncerEmpty">No bouncer is registered, so nothing enforces the decisions.</p>}
      <ul>
        {items.map((item) => (
          <li key={item.name} className={`bouncer bouncer--${item.status}`} title={[item.type, item.version, item.ip].filter(Boolean).join(" · ")}>
            <span className="bouncerDot" aria-hidden="true" />
            <span className="bouncerName">{item.name}</span>
            <span className="bouncerMeta">{[item.type.replace(/^crowdsec-/, ""), item.version].filter(Boolean).join(" ")}</span>
            <span className="bouncerPull">{STATUS_LABEL[item.status] === "OK" ? formatPullAge(item.ageSeconds) : `${STATUS_LABEL[item.status]}${item.status === "stale" ? ` · ${formatPullAge(item.ageSeconds)}` : ""}`}</span>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <p className="bouncerEmpty" title="Earlier containers of this app left these entries behind. CrowdSec cannot delete them one by one; `cscli bouncers prune` removes them.">
          +{hidden} old crowdsec-map {hidden === 1 ? "entry" : "entries"} hidden
        </p>
      )}
    </div>
  );
}
