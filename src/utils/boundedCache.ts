/**
 * Size-bounded in-memory LRU cache with optional per-entry TTL expiration.
 * Keeps client-side service caches from growing without bound across long sessions.
 */
export class BoundedTtlCache<K, V> {
  private readonly store = new Map<K, { timestamp: number; value: V }>();
  private readonly maxEntries: number;
  private readonly ttlMs: number | null;

  constructor(maxEntries: number, ttlMs?: number) {
    this.maxEntries = Math.max(1, maxEntries);
    this.ttlMs = ttlMs ?? null;
  }

  get(key: K, now = Date.now()): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (this.ttlMs !== null && now - entry.timestamp >= this.ttlMs) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh recency for LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V, now = Date.now()): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    if (this.ttlMs !== null) {
      for (const [k, entry] of this.store) {
        if (now - entry.timestamp >= this.ttlMs) {
          this.store.delete(k);
        }
      }
    }
    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
    this.store.set(key, { timestamp: now, value });
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}
