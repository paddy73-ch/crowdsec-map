import { useMemo } from "react";
import { ScenarioLink } from "./ScenarioLink.jsx";
import { alertOrigin, getEventStatus, readableScenario } from "../lib/events.js";
import { SortableHeader, sortTableItems, useTableSort } from "../lib/tableSort.jsx";
import { formatTime } from "../lib/format.js";

const EVENT_SORT_COLUMNS = [
  { key: "createdAt", label: "Time", type: "time", value: (item) => item.createdAt },
  { key: "ip", label: "Source IP", type: "ip", value: (item) => item.ip },
  { key: "country", label: "Country", type: "text", value: (item) => item.country },
  { key: "scenario", label: "Scenario", type: "text", value: (item) => readableScenario(item.scenario) },
  { key: "asn", label: "ASN / provider", type: "text", value: (item) => item.asn || item.asName },
  { key: "origin", label: "Origin", type: "text", value: (item) => alertOrigin(item) },
  { key: "count", label: "Attempts", type: "number", value: (item) => item.count || 1 },
  { key: "status", label: "Status", type: "text", value: () => "" },
];

export function EventTable({ attacks, activeBans, bansKnown, endedBans, selectedEvent, onSelectEvent }) {
  const banned = useMemo(() => new Set(activeBans.map((item) => item.ip || item.value).filter(Boolean)), [activeBans]);
  const [sort, toggleSort] = useTableSort(EVENT_SORT_STORAGE_KEY, EVENT_SORT_COLUMNS);
  const columns = useMemo(() => EVENT_SORT_COLUMNS.map((column) => column.key === "status"
    ? { ...column, value: (item) => getEventStatus(item, banned, bansKnown, endedBans).label }
    : column), [banned, bansKnown, endedBans]);
  const rows = useMemo(() => sortTableItems(attacks, sort, columns).slice(0, 12), [attacks, sort, columns]);
  return (
    <section className="eventTablePanel">
      <header><div><h3>Recent security events</h3><p>Click an event to investigate its source IP.</p></div><span>{attacks.length} matching</span></header>
      <div className="eventTableScroll"><table className="eventTable"><thead><tr>{EVENT_SORT_COLUMNS.map((column) => <SortableHeader key={column.key} column={column} sort={sort} onSort={toggleSort} />)}</tr></thead><tbody>
        {rows.map((item, index) => { const status = getEventStatus(item, banned, bansKnown, endedBans); const selected = selectedEvent === item; return <tr className={selected ? "selected" : ""} aria-selected={selected} key={`${item.id || item.ip}-${index}`} onClick={() => item.ip && onSelectEvent(item)} tabIndex={0} onKeyDown={(event) => event.key === "Enter" && item.ip && onSelectEvent(item)}><td>{formatTime(item.createdAt)}</td><td><strong>{item.ip || "unknown"}</strong></td><td>{item.country || "Unknown"}</td><td title={item.scenario}><ScenarioLink value={item.scenario}>{readableScenario(item.scenario)}</ScenarioLink></td><td>{item.asn || item.asName || "—"}</td><td>{alertOrigin(item)}</td><td>{item.count || 1}</td><td><span className={`eventStatus ${status.key}`}>{status.label}</span></td></tr>; })}
        {!rows.length && <tr><td colSpan="8" className="eventTableEmpty">No events match the current filters.</td></tr>}
      </tbody></table></div>
    </section>
  );
}

const EVENT_SORT_STORAGE_KEY = "crowdsec-map.eventSort";
