# Saved searches and JSON export

German version: [saved-searches-export-de.md](saved-searches-export-de.md)

## Saved searches (Decisions)

A search in the Decisions view is the search text plus the origin tile filter (`CrowdSec`, `CAPI`, `Lists`, ...). You can keep searches you use often.

1. Search or click an origin tile as usual.
2. Open **Saved** next to the search field, type a name and click **Save search**. Saving under an existing name replaces that search.
3. Later, open **Saved** and click the name: search text and origin filter are set again. The cross next to a name deletes it.

Below the saved searches, **Recent** lists the last five searches you ran, so you can repeat one without saving it.

Saved and recent searches live in your browser (`crowdsec-map-saved-searches`), up to 30 saved ones. They are part of the browser settings in [Settings > Backup](backup.md) and come back after a restore.

## JSON export

- **Decisions:** `Export` next to the search field downloads **all** decisions that match the current search and origin filter, not only the page on screen. This works for blocklists with tens of thousands of entries as well. The file `crowdsec-decisions-YYYY-MM-DD.json` has the fields `exportedAt`, `cachedAt`, `filter` (search and origin), `total` (all decisions), `count` (exported decisions) and `decisions`. Decisions are not grouped per IP in the file: one entry per decision. If you sorted the table, the file uses the same order.
- **Alerts:** `Export JSON` in the header of the Live table (Recent security events) downloads the events that match the current Live filters as `crowdsec-alerts-YYYY-MM-DD.json` (`exportedAt`, `count`, `alerts`). These are the alerts the Live view currently holds, not the whole history.

The export is a read operation. It always needs the login when one is set up, also with `AUTH_SCOPE=actions` (the export lists every decision at once, so it is not part of the open map). The same data is available for scripts at `GET /api/export/decisions?search=...&origin=...&sort=...&direction=asc|desc`. In [demo mode](demo.md) the export contains the demo snapshot minus the IPs you deleted or allowlisted in the simulation.
