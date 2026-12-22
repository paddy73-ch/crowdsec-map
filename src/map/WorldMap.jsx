import { useEffect, useMemo } from "react";
import { ArrowUpRight, Maximize2, X } from "lucide-react";
import { geoEqualEarth, geoPath } from "d3-geo";
import { MapLoadingStatus } from "./MapPlaceholder.jsx";
import { countries } from "./countries.js";
import { DEFAULT_HOME } from "../lib/constants.js";
import { ActivityTrend } from "../components/ActivityTrend.jsx";
import { groupEventSources, readableScenario } from "../lib/events.js";
import { compactMapAttacks, createArcPath, getAgeClass, getAttackMarkerRadii, getSignalDuration } from "./mapGeometry.js";
import { Timeline } from "./Timeline.jsx";
import { formatTime } from "../lib/format.js";
import { t, tp } from "../i18n/index.js";

const MAX_MAP_POINTS = 180;

// Honeypot hits are always purple, whatever their age, so they stand out from real attacks.
function pointClass(attack) {
  return attack.origin === "honeypot" ? "originHoneypot" : getAgeClass(attack.createdAt);
}

const MAX_SIGNAL_PATHS = 30;

export function WorldMap({ attacks, home, showPaths = true, initialLoading = false, expanded = false, onExpand, onSelectPoint }) {
  const projection = useMemo(() => geoEqualEarth().fitSize([1120, 590], { type: "Sphere" }), []);
  const path = useMemo(() => geoPath(projection), [projection]);
  const homePoint = projection([(home || DEFAULT_HOME).longitude, (home || DEFAULT_HOME).latitude]);
  const mapAttacks = useMemo(() => compactMapAttacks(attacks), [attacks]);
  const plotted = mapAttacks.slice(0, MAX_MAP_POINTS)
    .map((attack) => {
      const point = projection([attack.longitude, attack.latitude]);
      return point && homePoint ? { ...attack, x: point[0], y: point[1], hx: homePoint[0], hy: homePoint[1] } : null;
    })
    .filter(Boolean);
  const activePaths = (showPaths ? plotted.slice(0, MAX_SIGNAL_PATHS) : []).map((attack) => ({
    ...attack,
    arcPath: createArcPath(attack)
  }));

  return (
    <div className={`mapWrap ${expanded ? "mapWrapExpanded" : ""}`} onClick={!expanded ? onExpand : undefined} role={!expanded ? "button" : undefined} tabIndex={!expanded ? 0 : undefined} onKeyDown={(event) => !expanded && (event.key === "Enter" || event.key === " ") && onExpand?.()}>
      {!expanded && <button type="button" className="mapExpandButton" title={t("Expand live map")} aria-label={t("Expand live map")} onClick={(event) => { event.stopPropagation(); onExpand?.(); }}><Maximize2 size={16} /></button>}
      {initialLoading && <MapLoadingStatus />}
      <svg viewBox="0 0 1120 590" role="img" aria-label={t("World map of CrowdSec alerts")}>
        <defs>
          <radialGradient id="pulse" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffcf6e" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#ff4d6d" stopOpacity="0.05" />
          </radialGradient>
        </defs>
        <path className="sphere" d={path({ type: "Sphere" })} />
        {countries.map((country, index) => (
          <path key={`${country.id || "country"}-${index}`} className="country" d={path(country)} />
        ))}
        {activePaths.map((attack) => (
          <path
            className={`arc ${pointClass(attack)}`}
            key={`${attack.id}-arc`}
            d={attack.arcPath}
          />
        ))}
        {activePaths.map((attack, index) => (
          <circle className={`signalRunner ${pointClass(attack)}`} r={Math.min(4.5, 2.4 + attack.count / 7)} key={`${attack.id}-runner`}>
            <animateMotion
              dur={`${getSignalDuration(attack.count, index)}s`}
              begin={`${(index % 7) * -0.55}s`}
              repeatCount="indefinite"
              path={attack.arcPath}
            />
          </circle>
        ))}
        <circle className="homeRing" cx={homePoint[0]} cy={homePoint[1]} r="11" />
        <circle className="homeDot" cx={homePoint[0]} cy={homePoint[1]} r="4" />
        {plotted.map((attack) => {
          const radii = getAttackMarkerRadii(attack.count);
          return (
          <g className={`attackPoint ${pointClass(attack)} ${expanded ? "interactive" : ""}`} key={attack.id} role={expanded ? "button" : undefined} tabIndex={expanded ? 0 : undefined} onClick={expanded ? (event) => { event.stopPropagation(); onSelectPoint?.(attack); } : undefined} onKeyDown={expanded ? (event) => (event.key === "Enter" || event.key === " ") && onSelectPoint?.(attack) : undefined}>
            <circle cx={attack.x} cy={attack.y} r={radii.glow} fill="url(#pulse)" />
            <circle cx={attack.x} cy={attack.y} r={radii.core} />
            <title>{`${attack.country} ${tp("{count} source", "{count} sources", attack.sourceCount)} ${attack.scenario}`}</title>
          </g>
          );
        })}
      </svg>
    </div>
  );
}

export function ExpandedMapModal({ attacks, home, error, selectedGroup, onSelectGroup, onClose, onInspect, onInvestigate }) {
  useEffect(() => {
    const closeOnEscape = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);
  const sources = selectedGroup ? groupEventSources(selectedGroup.attacks || []) : [];
  return (
    <div className="expandedMapBackdrop" role="presentation">
      <section className="expandedMapModal" role="dialog" aria-modal="true" aria-label={t("Expanded live attack map")}>
        <header><div><span>{t("Live map investigation")}</span><h2>{t("Attack sources")}</h2><p>{t("Click a source point to inspect its IPs, ASNs and scenarios.")}</p></div><button type="button" onClick={onClose} aria-label={t("Close expanded map")}><X size={20} /></button></header>
        <div className="expandedMapBody">
          <div className="expandedMapCanvas"><WorldMap attacks={attacks} home={home} expanded showPaths onSelectPoint={onSelectGroup} /></div>
          <div className="expandedMapInsights">
            <ActivityTrend attacks={attacks} onSelectBucket={(bucket) => onInspect({ title: t("Attack activity · {label}", { label: bucket.label }), subtitle: t("{count} attempts in this time segment", { count: bucket.count }), attacks: bucket.attacks })} />
            <Timeline attacks={attacks} error={error} onSelectGroup={(group) => onInspect({ title: t("Timeline · {ip}", { ip: group.ip }), subtitle: t("{totalCount} attempts around {value}", { totalCount: group.totalCount, value: formatTime(group.createdAt) }), attacks: group.attacks })} />
          </div>
          {selectedGroup && <aside className="mapSourcePanel"><header><div><span>{selectedGroup.country || t("Unknown")}</span><h3>{tp("{count} source", "{count} sources", selectedGroup.sourceCount)}</h3><p>{t("{count} attempts", { count: selectedGroup.count })} · {readableScenario(selectedGroup.scenario)}</p></div><button type="button" onClick={() => onSelectGroup(null)} aria-label={t("Close source details")}><X size={16} /></button></header><div className="mapSourceList">{sources.map((source) => <article key={source.ip}><div><strong>{source.ip}</strong><span>{source.asn || t("ASN / provider unavailable")}</span><small>{source.scenarios.join(" · ")}</small></div><button type="button" onClick={() => onInvestigate(source.ip)}>{t("Investigate IP")} <ArrowUpRight size={14} /></button></article>)}</div></aside>}
        </div>
      </section>
    </div>
  );
}
