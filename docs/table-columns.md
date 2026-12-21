# Movable table columns

The tables in **Live** (Recent security events), **Decisions** and **History** let you choose which columns you see and in which order.

## Use it

1. Open the `Columns` menu above the table.
2. Untick a column to hide it, tick it to show it again. The last visible column cannot be hidden.
3. Change the order by dragging a column header onto another header, or with the arrow buttons in the menu (keyboard friendly).
4. `Reset columns` restores the default layout.

On phones the menu only shows and hides columns. Dragging and the arrow buttons are desktop features.

## Where it is stored

Each table keeps its own layout in the browser (`crowdsec-map-columns-events`, `crowdsec-map-columns-decisions`, `crowdsec-map-columns-history`). The default layout is not stored. The layouts are part of the browser settings in [Settings > Backup](backup.md), so they come back after a restore. Sorting is independent of the layout and keeps working on hidden-and-shown columns.
