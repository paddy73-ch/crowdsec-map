import { Fragment, useMemo } from "react";
import { Download } from "lucide-react";
import { downloadJson, todayStamp } from "../lib/download.js";
import { ScenarioLink } from "./ScenarioLink.jsx";
import { alertOrigin, getEventStatus, readableScenario } from "../lib/events.js";
import { SortableHeader, sortTableItems, useTableSort } from "../lib/tableSort.jsx";
import { formatTime } from "../lib/format.js";
import { ColumnMenu, useColumnDrag, useTableColumns } from "../lib/tableColumns.jsx";
import { OwnDeviceChip } from "../lib/ownDevices.jsx";
import { t, tp } from "../i18n/index.js";

const EVENT_SORT_COLUMNS = [
  { key: "createdAt", label: t("Time"), type: "time", value: (item) => item.createdAt },
  { key: "ip", label: t("Source IP"), type: "ip", value: (item) => item.ip },
  { key: "country", label: t("Country"), type: "text", value: (item) => item.country },
  { key: "scenario", label: t("Scenario"), type: "text", value: (item) => readableScenario(item.scenario) },
  { key: "asn", label: t("ASN / provider"), type: "text", value: (item) => item.asn || item.asName },
  { key: "origin", label: t("Origin"), type: "text", value: (item) => alertOrigin(item) },
  { key: "count", label: t("Attempts"), type: "number", value: (item) => item.count || 1 },
  { key: "status", label: t("Status"), type: "text", value: () => "" },
];

const EVENT_CELLS = {
  createdAt: (item) => <td>{formatTime(item.createdAt)}</td>,
  ip: (item) => <td><strong>{item.ip || t("unknown")}</strong><OwnDeviceChip ip={item.ip} /></td>,
  country: (item) => <td>{item.country || t("Unknown")}</td>,
  scenario: (item) => <td title={item.scenario}><ScenarioLink value={item.scenario}>{readableScenario(item.scenario)}</ScenarioLink></td>,
  asn: (item) => <td>{item.asn || item.asName || "—"}</td>,
  origin: (item) => <td>{alertOrigin(item) === "honeypot" ? <span className="originChip honeypot">{t("honeypot")}</span> : alertOrigin(item)}</td>,
  count: (item) => <td>{item.count || 1}</td>,
  status: (item, status) => <td><span className={`eventStatus ${status.key}`}>{status.label}</span>{item.succeededCount > 0 && <span className="eventStatus succeeded" title={tp("{count} request answered with 2xx", "{count} requests answered with 2xx", item.succeededCount)}>{t("2xx")}</span>}</td>,
};

export function EventTable({ attacks, activeBans, bansKnown, endedBans, selectedEvent, onSelectEvent }) {
  const banned = useMemo(() => new Set(activeBans.map((item) => item.ip || item.value).filter(Boolean)), [activeBans]);
  const [sort, toggleSort] = useTableSort(EVENT_SORT_STORAGE_KEY, EVENT_SORT_COLUMNS);
  const layout = useTableColumns("events", EVENT_SORT_COLUMNS);
  const headerProps = useColumnDrag(layout.move);
  const columns = useMemo(() => EVENT_SORT_COLUMNS.map((column) => column.key === "status"
    ? { ...column, value: (item) => getEventStatus(item, banned, bansKnown, endedBans).label }
    : column), [banned, bansKnown, endedBans]);
  const rows = useMemo(() => sortTableItems(attacks, sort, columns).slice(0, 12), [attacks, sort, columns]);
  return (
    <section className="eventTablePanel">
      <header><div><h3>{t("Recent security events")}</h3><p>{t("Click an event to investigate its source IP.")}</p></div><span>{t("{count} matching", { count: attacks.length })}</span><button type="button" className="columnMenuButton eventExport" disabled={!attacks.length} onClick={() => downloadJson(`crowdsec-alerts-${todayStamp()}.json`, { exportedAt: new Date().toISOString(), count: attacks.length, alerts: attacks })} title={t("Download the matching events as a JSON file")}><Download size={15} /><span>{t("Export JSON")}</span></button><ColumnMenu columns={EVENT_SORT_COLUMNS} state={layout} /></header>
      <div className="eventTableScroll"><table className="eventTable"><thead><tr>{layout.visible.map((column) => <SortableHeader key={column.key} column={column} sort={sort} onSort={toggleSort} headerProps={headerProps(column.key)} />)}</tr></thead><tbody>
        {rows.map((item, index) => { const status = getEventStatus(item, banned, bansKnown, endedBans); const selected = selectedEvent === item; return <tr className={selected ? "selected" : ""} aria-selected={selected} key={`${item.id || item.ip}-${index}`} onClick={() => item.ip && onSelectEvent(item)} tabIndex={0} onKeyDown={(event) => event.key === "Enter" && item.ip && onSelectEvent(item)}>{layout.visible.map((column) => <Fragment key={column.key}>{EVENT_CELLS[column.key](item, status)}</Fragment>)}</tr>; })}
        {!rows.length && <tr><td colSpan={layout.visible.length} className="eventTableEmpty">{t("No events match the current filters.")}</td></tr>}
      </tbody></table></div>
    </section>
  );
}

const EVENT_SORT_STORAGE_KEY = "crowdsec-map.eventSort";
