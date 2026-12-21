// Pure helpers for movable / hideable table columns. Kept free of React so they can be unit-tested.

export const COLUMN_STORAGE_PREFIX = "crowdsec-map-columns-";

// Turns stored preferences into a valid { order, hidden } for the given column keys.
// Unknown keys are dropped, new keys are appended, and at least one column stays visible.
export function normalizeColumnPrefs(stored, keys) {
  const known = new Set(keys);
  const order = [];
  if (Array.isArray(stored?.order)) {
    for (const key of stored.order) {
      if (known.has(key) && !order.includes(key)) order.push(key);
    }
  }
  for (const key of keys) {
    if (!order.includes(key)) order.push(key);
  }
  const hidden = Array.isArray(stored?.hidden) ? [...new Set(stored.hidden.filter((key) => known.has(key)))] : [];
  if (hidden.length >= order.length) hidden.length = 0;
  return { order, hidden };
}

export function parseColumnPrefs(raw, keys) {
  let stored = null;
  try {
    stored = raw ? JSON.parse(raw) : null;
  } catch {
    stored = null;
  }
  return normalizeColumnPrefs(stored, keys);
}

export function moveColumn(order, from, to) {
  const fromIndex = order.indexOf(from);
  const toIndex = order.indexOf(to);
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return order;
  const next = order.slice();
  next.splice(fromIndex, 1);
  next.splice(toIndex, 0, from);
  return next;
}

export function toggleColumn(prefs, key) {
  if (!prefs.order.includes(key)) return prefs;
  if (prefs.hidden.includes(key)) return { ...prefs, hidden: prefs.hidden.filter((entry) => entry !== key) };
  // Never hide the last visible column.
  if (prefs.order.length - prefs.hidden.length <= 1) return prefs;
  return { ...prefs, hidden: [...prefs.hidden, key] };
}

export function isDefaultColumnPrefs(prefs, keys) {
  return prefs.hidden.length === 0 && prefs.order.length === keys.length && prefs.order.every((key, index) => key === keys[index]);
}

export function visibleColumnKeys(prefs) {
  return prefs.order.filter((key) => !prefs.hidden.includes(key));
}
