import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, BarChart3, RefreshCcw, Timer, X } from "lucide-react";
import { APP_VERSION, HISTORY_GROUP_OPTIONS } from "../lib/constants.js";
import { recordViewLoad } from "../lib/loadTimings.js";
import { Metric } from "../components/Metrics.jsx";
import { SortableHeader, sortTableItems, useTableSort } from "../lib/tableSort.jsx";
import { HistoryTrends } from "../components/HistoryTrends.jsx";
import { HistoryWaves } from "../components/HistoryWaves.jsx";
import { IpDetailModal } from "../components/IpDetailModal.jsx";
import { ColumnMenu, useColumnDrag, useTableColumns } from "../lib/tableColumns.jsx";
import { formatRelativeTime, getHistoryGroupLabel, isIpAddress } from "../lib/format.js";
import { t } from "../i18n/index.js";

const HISTORY_DAYS_OPTIONS = [7, 30, 90];

const HISTORY_SORT_STORAGE_KEY = "crowdsec-map.historySort";

const HISTORY_SORT_COLUMNS = [
  { key: "label", label: t("Group"), type: "text", value: (item) => item.label },
  { key: "daysSeen", label: t("Days"), type: "number", value: (item) => item.daysSeen },
  { key: "alerts", label: t("Log events"), type: "number", value: (item) => item.alerts },
  { key: "ipCount", label: "IPs", type: "number", value: (item) => item.ipCount },
  { key: "lastSeen", label: t("Last seen"), type: "time", value: (item) => item.lastSeen },
  { key: "topScenario", label: t("Top scenario"), type: "text", value: (item) => item.topScenario },
  { key: "topCountry", label: t("Country"), type: "text", value: (item) => item.topCountry },
];

function HistoryCells({ column, item, days, maxAlerts }) {
  switch (column) {
    case "label": return (
      <td>
        <strong title={item.label}>{item.label}</strong>
        <div className="historyBar"><i style={{ width: `${Math.max(4, (item.alerts / maxAlerts) * 100)}%` }} /></div>
      </td>
    );
    case "daysSeen": return <td>{item.daysSeen}/{days}</td>;
    case "alerts": return <td>{item.alerts}</td>;
    case "ipCount": return <td>{item.ipCount}</td>;
    case "lastSeen": return <td title={item.lastSeen}>{formatRelativeTime(item.lastSeen)}</td>;
    case "topScenario": return <td title={item.topScenario}>{item.topScenario}</td>;
    default: return <td>{item.topCountry}</td>;
  }
}

export function HistoryView({ canBan = false }) {
  const [mode, setMode] = useState("recurring");
  const [days, setDays] = useState(30);
  const [groupBy, setGroupBy] = useState("cidr24");
  const [history, setHistory] = useState(null);
  const [selectedIp, setSelectedIp] = useState("");
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sort, toggleSort] = useTableSort(HISTORY_SORT_STORAGE_KEY, HISTORY_SORT_COLUMNS);
  const layout = useTableColumns("history", HISTORY_SORT_COLUMNS);
  const headerProps = useColumnDrag(layout.move);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ days: String(days), groupBy });
      const response = await fetch(`/api/history?${params}`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      setHistory(await response.json());
      recordViewLoad("history", `/api/history?${params}`, APP_VERSION);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [days, groupBy]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const maxAlerts = Math.max(...(history?.items || []).map((item) => item.alerts), 1);
  const sortedItems = useMemo(() => sortTableItems(history?.items || [], sort, HISTORY_SORT_COLUMNS), [history, sort]);

  return (
    <section className={`historyView${mode !== "recurring" ? " trendsMode" : ""}`}>
      <div className="historyControls">
        <div className="segmented" role="group" aria-label={t("History time range")}>
          {HISTORY_DAYS_OPTIONS.map((value) => (
            <button
              type="button"
              className={days === value ? "active" : ""}
              key={value}
              onClick={() => setDays(value)}
            >
              {value}d
            </button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label={t("History mode")}>
          <button type="button" className={mode === "recurring" ? "active" : ""} onClick={() => setMode("recurring")}>{t("Recurring")}</button>
          <button type="button" className={mode === "trends" ? "active" : ""} onClick={() => setMode("trends")}>{t("Trends")}</button>
          <button type="button" className={mode === "waves" ? "active" : ""} onClick={() => setMode("waves")}>{t("Waves")}</button>
        </div>
        {mode === "recurring" && (
          <>
            <div className="segmented wide" role="group" aria-label={t("History grouping")}>
              {HISTORY_GROUP_OPTIONS.map(([value, label]) => (
                <button
                  type="button"
                  className={groupBy === value ? "active" : ""}
                  key={value}
                  onClick={() => setGroupBy(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button type="button" className="historyRefresh" onClick={loadHistory} disabled={loading} title={t("Refresh history")}>
              <RefreshCcw size={16} className={loading ? "spin" : ""} />
            </button>
          </>
        )}
      </div>

      {mode === "trends" ? <HistoryTrends days={days} /> : mode === "waves" ? <HistoryWaves days={days} canBan={canBan} /> : (
        <>

      <div className="historySummary">
        <Metric icon={<BarChart3 />} label={t("Groups")} value={history?.items?.length || 0} />
        <Metric icon={<Activity />} label={t("Recorded Alerts")} value={history?.matchedEvents || 0} />
        <Metric icon={<Timer />} label={t("Window")} value={`${history?.days || days}d`} />
      </div>

      <p className="historySourceNote">{t("Recorded locally by CrowdSec Map. This archive can include alerts that CrowdSec no longer retains.")}</p>

      <div className="historyTableWrap">
        {error && <div className="warning">{error}</div>}
        {!error && history?.items?.length === 0 && (
          <div className="historyEmpty">
            <strong>{t("No history yet")}</strong>
            <span>{t("History starts filling when live data is refreshed.")}</span>
          </div>
        )}
        {history?.items?.length > 0 && (
          <>
          <div className="columnMenuBar"><ColumnMenu columns={HISTORY_SORT_COLUMNS} state={layout} /></div>
          <table className="historyTable">
            <thead>
              <tr>
                {layout.visible.map((column) => (
                  <SortableHeader
                    key={column.key}
                    column={column}
                    label={column.key === "label" ? getHistoryGroupLabel(groupBy) : column.label}
                    sort={sort}
                    onSort={toggleSort}
                    headerProps={headerProps(column.key)}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {sortedItems.map((item) => {
                const isIpRow = groupBy === "ip" && isIpAddress(item.label);
                const isGroupRow = !isIpRow;
                return (
                <tr
                  className={isIpRow || isGroupRow ? "clickableRow" : ""}
                  key={item.label}
                  onClick={() => {
                    if (isIpRow) {
                      setSelectedIp(item.label);
                      return;
                    }
                    setSelectedGroup({ groupBy, label: item.label });
                  }}
                >
                  {layout.visible.map((column) => <HistoryCells key={column.key} column={column.key} item={item} days={history.days} maxAlerts={maxAlerts} />)}
                </tr>
                );
              })}
            </tbody>
          </table>
          </>
        )}
      </div>
        </>
      )}
      {selectedIp && (
        <IpDetailModal
          days={days}
          ip={selectedIp}
          onClose={() => setSelectedIp("")}
        />
      )}
      {selectedGroup && (
        <GroupDetailModal
          days={days}
          group={selectedGroup}
          onClose={() => setSelectedGroup(null)}
          onSelectIp={(ip) => {
            setSelectedGroup(null);
            setSelectedIp(ip);
          }}
        />
      )}
    </section>
  );
}

function GroupDetailModal({ group, days, onClose, onSelectIp }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        days: String(days),
        groupBy: group.groupBy,
        label: group.label
      });
      const response = await fetch(`/api/history/group?${params}`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      setDetail(await response.json());
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [days, group.groupBy, group.label]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const maxAlerts = Math.max(...(detail?.items || []).map((item) => item.alerts), 1);

  return (
    <div className="modalBackdrop" role="presentation" onClick={onClose}>
      <section className="ipModal groupModal" role="dialog" aria-modal="true" aria-labelledby="group-detail-title" onClick={(event) => event.stopPropagation()}>
        <header className="modalHeader">
          <div>
            <h3 id="group-detail-title">{group.label}</h3>
            <p>{getHistoryGroupLabel(group.groupBy)} · {t("{days}d window · select an IP for cscli details", { days })}</p>
          </div>
          <button type="button" onClick={onClose} title={t("Close")} aria-label={t("Close")}>
            <X size={18} />
          </button>
        </header>

        {error && <div className="warning">{error}</div>}
        {loading && <div className="modalLoading">{t("Loading group IPs...")}</div>}
        {!loading && detail && (
          <>
            <div className="ipSummaryGrid">
              <Metric icon={<BarChart3 />} label={t("IPs")} value={detail.items.length || 0} />
              <Metric icon={<Activity />} label={t("Recorded Alerts")} value={detail.matchedEvents || 0} />
              <Metric icon={<Timer />} label={t("Window")} value={`${detail.days}d`} />
            </div>

            <div className="groupIpList">
              {detail.items.length === 0 ? (
                <p>{t("No IPs found in the selected window.")}</p>
              ) : (
                detail.items.map((item) => (
                  <button type="button" className="groupIpRow" key={item.ip} onClick={() => onSelectIp(item.ip)}>
                    <span>
                      <strong>{item.ip}</strong>
                      <i style={{ width: `${Math.max(4, (item.alerts / maxAlerts) * 100)}%` }} />
                    </span>
                    <em>{t("{count} log events", { count: item.alerts })}</em>
                    <small>{t("{seen}/{days} days", { seen: item.daysSeen, days: detail.days })}</small>
                    <small title={item.topScenario}>{item.topScenario}</small>
                    <small>{item.topCountry}</small>
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
