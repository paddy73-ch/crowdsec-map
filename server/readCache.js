// Small TTL cache with a size limit, shared by the polled read endpoints.
// The oldest entry is dropped when the limit is reached, and expired entries
// are removed on access and by an occasional sweep, so memory stays bounded.
export const READ_CACHE_MAX_ENTRIES = 200;

export function createReadCache({ maxEntries = READ_CACHE_MAX_ENTRIES, now = Date.now } = {}) {
  const entries = new Map();

  function sweep() {
    const time = now();
    for (const [key, entry] of entries) if (!entry.pending && entry.expiresAt <= time) entries.delete(key);
  }

  function store(key, entry) {
    entries.delete(key);
    entries.set(key, entry);
    if (entries.size > maxEntries) {
      sweep();
      while (entries.size > maxEntries) entries.delete(entries.keys().next().value);
    }
  }

  async function cachedGet(key, ttlSeconds, producer) {
    const cached = entries.get(key);
    if (cached?.pending) return cached.pending;
    if (cached && cached.expiresAt > now()) return cached.value;
    if (cached) entries.delete(key);
    const pending = Promise.resolve().then(producer).then((value) => {
      // A clear() while the producer ran must not bring the old value back.
      if (entries.get(key)?.pending === pending) store(key, { value, expiresAt: now() + ttlSeconds * 1000 });
      return value;
    }, (error) => {
      if (entries.get(key)?.pending === pending) entries.delete(key);
      throw error;
    });
    store(key, { pending });
    return pending;
  }

  return { cachedGet, clear: () => entries.clear(), sweep, size: () => entries.size };
}

// Cache key from the path plus only the query parameters the endpoint reads,
// so unknown parameters cannot create endless distinct entries.
export function cacheKey(request, names = []) {
  const parts = names
    .filter((name) => request.query?.[name] !== undefined)
    .map((name) => `${name}=${String(request.query[name]).slice(0, 300)}`);
  return `${request.path}?${parts.join("&")}`;
}
