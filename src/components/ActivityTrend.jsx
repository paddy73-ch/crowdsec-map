import { useMemo } from "react";
import { buildTrendBuckets } from "../lib/events.js";
import { t } from "../i18n/index.js";

export function ActivityTrend({ attacks, onSelectBucket }) {
  const buckets = useMemo(() => buildTrendBuckets(attacks, 24), [attacks]);
  const max = Math.max(1, ...buckets.map((item) => item.count));
  return (
    <section className="activityTrend" aria-label={t("Attack activity over time")}>
      <header><div><h3>{t("Attack activity")}</h3><p>{t("Filtered event volume over the current alert window")}</p></div><strong>{t("{count} attempts", { count: attacks.reduce((sum, item) => sum + (Number(item.count) || 1), 0) })}</strong></header>
      <div className="trendBars">{buckets.map((item) => { const tooltip = `${item.dateLabel ? `${item.dateLabel} · ` : ""}${item.label} · ${t("{count} attempts", { count: item.count })}`; return <button type="button" className="trendBucket" key={item.key} data-tooltip={tooltip} aria-label={t("{tooltip} · open details", { tooltip })} disabled={!item.attacks.length} onClick={() => onSelectBucket(item)}><i style={{ height: `${Math.max(5, (item.count / max) * 100)}%` }} /></button>; })}</div>
    </section>
  );
}
