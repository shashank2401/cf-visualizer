export class BoundedCache<T> {
  private readonly entries = new Map<string, { value: T; bytes: number; expires: number }>();
  private totalBytes = 0;
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly ttlMs: number;
  constructor(maxEntries: number, maxBytes: number, ttlMs = 0) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    this.ttlMs = ttlMs;
  }
  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expires && Date.now() > entry.expires) {
      this.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }
  set(key: string, value: T, bytes = 0) {
    if (bytes > this.maxBytes) return;
    this.delete(key);
    const expires = this.ttlMs ? Date.now() + this.ttlMs : 0;
    this.entries.set(key, { value, bytes, expires });
    this.totalBytes += bytes;
    while (
      this.entries.size > this.maxEntries ||
      this.totalBytes > this.maxBytes
    ) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.delete(oldest);
    }
  }
  delete(key: string) {
    const existing = this.entries.get(key);
    if (!existing) return;
    this.totalBytes -= existing.bytes;
    this.entries.delete(key);
  }
  clear() {
    this.entries.clear();
    this.totalBytes = 0;
  }
  stats() {
    return { size: this.entries.size, bytes: this.totalBytes };
  }
}
