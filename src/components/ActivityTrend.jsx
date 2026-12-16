import { useMemo } from "react";
import { buildTrendBuckets } from "../lib/events.js";

export function ActivityTrend({ attacks, onSelectBucket }) {
  const buckets = useMemo(() => buildTrendBuckets(attacks, 24), [attacks]);
  const max = Math.max(1, ...buckets.map((item) => item.count));
  return (
    <section className="activityTrend" aria-label="Attack activity over time">
      <header><div><h3>Attack activity</h3><p>Filtered event volume over the current alert window</p></div><strong>{attacks.reduce((sum, item) => sum + (Number(item.count) || 1), 0)} attempts</strong></header>
      <div className="trendBars">{buckets.map((item) => { const tooltip = `${item.dateLabel ? `${item.dateLabel} · ` : ""}${item.label} · ${item.count} attempts`; return <button type="button" className="trendBucket" key={item.key} data-tooltip={tooltip} aria-label={`${tooltip} · open details`} disabled={!item.attacks.length} onClick={() => onSelectBucket(item)}><i style={{ height: `${Math.max(5, (item.count / max) * 100)}%` }} /></button>; })}</div>
    </section>
  );
}
