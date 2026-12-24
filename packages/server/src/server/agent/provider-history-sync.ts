import { withTimeout } from "../../utils/promise-timeout.js";
import type { AgentManager } from "./agent-manager.js";
import type { AgentStorage } from "./agent-storage.js";

export interface HistoryTarget {
  agentId: string;
  provider: string;
  sessionId: string;
  nativeHandle?: string;
  updatedAt: number;
}

interface HistorySyncOptions {
  storage: Pick<AgentStorage, "get">;
  list: AgentManager["listImportableSessions"];
  sync: (target: HistoryTarget, current: () => boolean) => Promise<boolean>;
  onFailure: (provider?: string) => void;
}

interface Watch {
  readers: number;
  handle?: string;
  applied?: number;
  pending?: number;
}

const CATALOG_FRESH_MS = 15_000;
const RECONNECT_CATALOG_MS = 90_000;
const POLL_MS = 12000;
const SETTLE_MS = 4000;

// A timeline subscription already follows navigation, reconnects and split
// panes. Multiple readers share one provider scan and one mutation per chat.
export class ProviderHistorySync {
  private readonly watches = new Map<string, Watch>();
  private readonly listings = new Map<string, Promise<Map<string, number>>>();
  private index?: {
    expires: number;
    request: ReturnType<HistorySyncOptions["list"]>;
    completeSize?: number;
  };
  private timer?: ReturnType<typeof setTimeout>;
  private scanning = false;
  constructor(private readonly options: HistorySyncOptions) {}

  invalidateCatalog() {
    this.index = undefined;
  }

  // Coalesce the startup scan, tablet reconnects and all pages of one read.
  // Only descriptors are held in memory. Never open a writer or create a
  // workspace just because a session appeared on disk.
  catalog(reconnectPageSize = 0) {
    const previous = this.index;
    const now = Date.now();
    if (previous && previous.expires > now) return previous.request;
    const request = this.options.list({
      limit: Number.MAX_SAFE_INTEGER,
      metadataOnly: true,
      fullCatalog: true,
    });
    const index: NonNullable<typeof this.index> = { request, expires: Infinity };
    this.index = index;
    void request.then(
      (listing) => {
        index.expires = Date.now() + CATALOG_FRESH_MS;
        if (!listing.providerErrors.length) index.completeSize = listing.sessions.length;
        return index;
      },
      () => {
        index.expires = 0;
        this.options.onFailure();
      },
    );
    // A new connection can paint the recent directory while slow providers
    // start. Never mix pages, serve partial results or delay the next poll.
    if (
      previous &&
      previous.completeSize &&
      previous.completeSize <= reconnectPageSize &&
      now - previous.expires + CATALOG_FRESH_MS <= RECONNECT_CATALOG_MS
    ) {
      return previous.request;
    }
    return request;
  }

  watch(ids: readonly string[]): () => void {
    const owned = new Map<string, Watch>();
    for (const id of new Set(ids)) {
      const watch = this.watches.get(id) ?? { readers: 0 };
      watch.readers++;
      this.watches.set(id, watch);
      owned.set(id, watch);
    }
    this.schedule(350);
    return () => {
      for (const [id, watch] of owned) {
        if (this.watches.get(id) === watch && --watch.readers === 0) this.watches.delete(id);
      }
      owned.clear();
      if (!this.watches.size) this.stop();
    };
  }

  stop() {
    this.watches.clear();
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private schedule(ms: number) {
    if (this.scanning || !this.watches.size) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), ms);
    this.timer.unref();
  }

  private async target(agentId: string): Promise<HistoryTarget | null> {
    const record = await this.options.storage.get(agentId);
    const handle = record?.persistence;
    if (!record || record.archivedAt || record.background || record.internal || !handle?.sessionId)
      return null;
    const provider = record.provider;
    return {
      agentId,
      provider,
      sessionId: handle.sessionId,
      nativeHandle: handle.nativeHandle,
      updatedAt: Date.parse(record.updatedAt),
    };
  }

  private activity(provider: string) {
    const existing = this.listings.get(provider);
    if (existing) return existing;
    const request = this.options
      .list({
        providerFilter: new Set([provider]),
        limit: 50,
        metadataOnly: true,
      })
      .then(async ({ sessions }) => {
        const activity = new Map(
          sessions.map((s) => [s.providerHandleId, s.lastActivityAt.getTime()]),
        );
        // A newly opened older chat can predate the fast activity window.
        // Keep the fresh window authoritative for prompt admission.
        if (this.index) {
          for (const row of (await this.index.request).sessions) {
            if (
              row.provider === provider &&
              !row.nativeArchived &&
              !activity.has(row.providerHandleId)
            )
              activity.set(row.providerHandleId, row.lastActivityAt.getTime());
          }
        }
        return activity;
      })
      .finally(() => this.listings.delete(provider));
    this.listings.set(provider, request);
    return request;
  }

  // The user may start typing before the next periodic check. Bound discovery
  // latency, but never race a runtime swap against the actual send.
  async beforeSend(agentId: string) {
    const watch = this.watches.get(agentId);
    if (!watch) return;
    const target = await this.target(agentId);
    if (!target) return;
    try {
      const activity = await withTimeout(
        this.activity(target.provider),
        2000,
        "History listing is slow",
      );
      const stamp = activity.get(target.sessionId) ?? activity.get(target.nativeHandle ?? "");
      if (stamp && Number.isFinite(stamp)) await this.consider(target, watch, stamp, true);
    } catch {
      this.options.onFailure(target.provider);
    }
  }

  private async tick() {
    this.scanning = true;
    try {
      const groups = new Map<string, Array<{ target: HistoryTarget; watch: Watch }>>();
      for (const [agentId, watch] of this.watches) {
        const target = await this.target(agentId);
        if (!target) continue;
        const { provider } = target;
        const group = groups.get(provider) ?? [];
        group.push({ target, watch });
        groups.set(provider, group);
      }
      await Promise.all(
        Array.from(groups, async ([provider, group]) => {
          try {
            const activity = await this.activity(provider);
            for (const { target, watch } of group) {
              const stamp =
                activity.get(target.sessionId) ?? activity.get(target.nativeHandle ?? "");
              if (!stamp || !Number.isFinite(stamp)) {
                watch.pending = undefined;
                continue;
              }
              try {
                await this.consider(target, watch, stamp);
              } catch {
                this.options.onFailure(provider);
              }
            }
          } catch {
            this.options.onFailure(provider);
          }
        }),
      );
    } catch {
      this.options.onFailure();
    } finally {
      this.scanning = false;
      const pending = [...this.watches.values()].some((w) => w.pending !== undefined);
      this.schedule(pending ? SETTLE_MS : POLL_MS);
    }
  }

  private async consider(target: HistoryTarget, watch: Watch, stamp: number, sending = false) {
    const current = () => this.watches.get(target.agentId) === watch;
    if (!current()) return;
    const handle = JSON.stringify([target.provider, target.sessionId, target.nativeHandle]);
    if (watch.handle !== handle) {
      watch.handle = handle;
      watch.applied = undefined;
      watch.pending = undefined;
    }
    // A reconnect may have just rewritten local timestamps while restoring
    // status. Only a completed replay proves the native revision was seen.
    if (stamp <= (watch.applied ?? 0)) {
      watch.pending = undefined;
      return;
    }
    // A writer may still be streaming. Require the same change twice, then
    // let the adapter replay a complete turn before advancing the cursor.
    if (!sending && (watch.pending !== stamp || Date.now() - stamp < SETTLE_MS)) {
      watch.pending = stamp;
      return;
    }
    watch.pending = undefined;
    if (await this.options.sync(target, current)) watch.applied = stamp;
  }
}
