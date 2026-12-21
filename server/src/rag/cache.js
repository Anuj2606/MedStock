/** Small LRU cache with per-entry TTL. */
export class TtlCache {
  constructor({ max = 500, ttlMs = 60_000 } = {}) {
    this.max = max;
    this.ttlMs = ttlMs;
    this.entries = new Map();
  }

  get(key) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expires < Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs = this.ttlMs) {
    this.entries.delete(key);
    this.entries.set(key, { value, expires: Date.now() + ttlMs });
    while (this.entries.size > this.max) {
      this.entries.delete(this.entries.keys().next().value);
    }
  }

  clear() {
    this.entries.clear();
  }
}

// Per-owner data version. Services bump it after a write so cached answers never go stale.
const versions = new Map();

let globalVersion = 0;

export function touchData(userId) {
  if (userId === undefined || userId === null) {
    globalVersion += 1; // owner unknown: invalidate everyone
    return;
  }
  const key = String(userId);
  versions.set(key, (versions.get(key) || 0) + 1);
}

export function getDataVersion(userId) {
  return `${globalVersion}.${versions.get(String(userId)) || 0}`;
}
