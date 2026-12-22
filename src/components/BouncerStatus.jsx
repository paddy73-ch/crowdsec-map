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

// Compact list like `cscli bouncers list`. Renders nothing while the status is unknown or unavailable.
export function BouncerCard({ bouncers }) {
  if (!bouncers?.available) return null;
  const items = bouncers.bouncers;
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
          <li key={item.name} className={`bouncer bouncer--${item.status}`} title={[item.type, item.version, item.ip].filter(Boolean).join(" · ")}>
            <span className="bouncerDot" aria-hidden="true" />
            <span className="bouncerName">{item.name}</span>
            <span className="bouncerMeta">{[item.type.replace(/^crowdsec-/, ""), item.version].filter(Boolean).join(" ")}</span>
            <span className="bouncerPull">{STATUS_LABEL[item.status] === "OK" ? formatPullAge(item.ageSeconds) : `${STATUS_LABEL[item.status]}${item.status === "stale" ? ` · ${formatPullAge(item.ageSeconds)}` : ""}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
