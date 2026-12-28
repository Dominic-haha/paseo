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
  backgroundAgentIds?: () => Promise<string[]>;
  list: AgentManager["listImportableSessions"];
  sync: (target: HistoryTarget, current: () => boolean) => Promise<boolean>;
  onFailure: (provider?: string) => void;
}

interface Watch {
  readers: number;
  provider?: string;
  handle?: string;
  applied?: number;
  pending?: number;
}

const CATALOG_FRESH_MS = 15_000;
const RECONNECT_CATALOG_MS = 90_000;
const POLL_MS = 12000;
const SETTLE_MS = 4000;
const CLAUDE_POLL_MS = 1800;
const CODEX_POLL_MS = 3500;
const FAST_SETTLE_MS = 800;

function fastHistory(provider: string) {
  return (
    provider === "claude" || (provider === "codex" && process.env.MOODYTIGER_CODEX_DESKTOP === "1")
  );
}

// A timeline subscription already follows navigation, reconnects and split
// panes. Multiple readers share one provider scan and one mutation per chat.
export class ProviderHistorySync {
  private readonly watches = new Map<string, Watch>();
  private readonly listings = new Map<string, Promise<Map<string, number>>>();
  private ready?: {
    listing: Awaited<ReturnType<HistorySyncOptions["list"]>>;
    at: number;
  };
  private index?: {
    expires: number;
    preview: Promise<Awaited<ReturnType<HistorySyncOptions["list"]>>>;
    request: ReturnType<HistorySyncOptions["list"]>;
  };
  private timer?: ReturnType<typeof setTimeout>;
  private scanning = false;
  private nextOtherScan = 0;
  private readonly startedAt = Date.now();
  private background = false;

  constructor(private readonly options: HistorySyncOptions) {
    this.background = !!options.backgroundAgentIds;
    if (this.background) this.schedule(CLAUDE_POLL_MS);
  }

  // Reader subscriptions disappear when iOS suspends the app. Track only
  // existing local desktop agents. Never import an agent just to watch it.
  private async refreshBackground() {
    if (!this.background || !this.options.backgroundAgentIds) return;
    const ids = new Set(await this.options.backgroundAgentIds());
    if (!this.background) return;
    for (const [id, watch] of this.watches) {
      if (!watch.readers && !ids.has(id)) this.watches.delete(id);
    }
    for (const id of ids) {
      if (!this.watches.has(id)) this.watches.set(id, { readers: 0 });
    }
  }

  invalidateCatalog() {
    this.index = undefined;
    this.ready = undefined;
  }

  // Only the automatic, first, single-page read may finish progressively.
  // Clients retain previously loaded rows for pending providers. All other
  // reads (including pagination) await the same complete scan.
  private firstPage(index: NonNullable<typeof this.index>, size: number) {
    if (size < 200 || index.expires !== Infinity) return index.request;
    // Progress is already gated on the primary providers being ready. Do not
    // add a fixed delay while unrelated providers are still starting.
    return Promise.race([
      index.request,
      index.preview.then((preview) => {
        if (this.index === index && preview.sessions.length > 0 && preview.sessions.length <= size)
          return preview;
        return index.request;
      }),
    ]);
  }

  // Coalesce the startup scan, tablet reconnects and all pages of one read.
  // Only descriptors are held in memory. Never open a writer or create a
  // workspace just because a session appeared on disk.
  catalog(reconnectPageSize = 0) {
    const previous = this.index;
    const now = Date.now();
    const cached = this.ready;
    const fast =
      cached &&
      cached.listing.sessions.length > 0 &&
      cached.listing.sessions.length <= reconnectPageSize &&
      now - cached.at <= RECONNECT_CATALOG_MS;
    if (previous && previous.expires > now) {
      if (fast && previous.expires === Infinity) return Promise.resolve(cached.listing);
      return this.firstPage(previous, reconnectPageSize);
    }
    let publish!: (result: Awaited<ReturnType<HistorySyncOptions["list"]>>) => void;
    const preview = new Promise<Awaited<ReturnType<HistorySyncOptions["list"]>>>((resolve) => {
      publish = resolve;
    });
    const request = this.options.list({
      limit: Number.MAX_SAFE_INTEGER,
      metadataOnly: true,
      fullCatalog: true,
      onCatalogProgress: publish,
    });
    const index: NonNullable<typeof this.index> = {
      request,
      preview,
      expires: Infinity,
    };
    this.index = index;
    void request.then(
      (listing) => {
        publish(listing);
        index.expires = Date.now() + CATALOG_FRESH_MS;
        if (this.index === index)
          this.ready = listing.providerErrors.length ? undefined : { listing, at: Date.now() };
        return index;
      },
      () => {
        index.expires = 0;
        this.options.onFailure();
      },
    );
    // A new connection can paint the recent directory while slow providers
    // start. A cached complete page takes priority over any preview.
    if (fast) return Promise.resolve(cached.listing);
    return this.firstPage(index, reconnectPageSize);
  }

  watch(ids: readonly string[]): () => void {
    const owned = new Map<string, Watch>();
    for (const id of new Set(ids)) {
      const watch = this.watches.get(id) ?? { readers: 0 };
      watch.readers++;
      this.watches.set(id, watch);
      owned.set(id, watch);
    }
    this.nextOtherScan = 0;
    this.schedule(350);
    return () => {
      for (const [id, watch] of owned) {
        if (this.watches.get(id) === watch && --watch.readers === 0) this.watches.delete(id);
      }
      owned.clear();
      if (!this.watches.size && !this.background) this.stop();
    };
  }

  stop() {
    this.background = false;
    this.watches.clear();
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private schedule(ms: number) {
    if (this.scanning || (!this.watches.size && !this.background)) return;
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
      .then(({ sessions }) => {
        const activity = new Map(
          sessions.map((s) => [s.providerHandleId, s.lastActivityAt.getTime()]),
        );
        // A newly opened older chat can predate the fast activity window.
        // Keep the fresh window authoritative for prompt admission.
        // An unrelated slow provider must never hold up a live chat.
        if (this.ready) {
          for (const row of this.ready.listing.sessions) {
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
    let fastDelay = this.background ? CLAUDE_POLL_MS : POLL_MS;
    try {
      await this.refreshBackground();
      const groups = new Map<string, Array<{ target: HistoryTarget; watch: Watch }>>();
      for (const [agentId, watch] of this.watches) {
        const target = await this.target(agentId);
        if (!target || (!watch.readers && !fastHistory(target.provider))) continue;
        const { provider } = target;
        const group = groups.get(provider) ?? [];
        group.push({ target, watch });
        groups.set(provider, group);
      }
      // Deliver foreground work before hydrating any background changes.
      for (const group of groups.values()) group.sort((a, b) => b.watch.readers - a.watch.readers);
      const scanOthers = Date.now() >= this.nextOtherScan;
      if (scanOthers) this.nextOtherScan = Date.now() + POLL_MS;
      await Promise.all(
        Array.from(groups, async ([provider, group]) => {
          if (fastHistory(provider))
            fastDelay = Math.min(fastDelay, provider === "claude" ? CLAUDE_POLL_MS : CODEX_POLL_MS);
          else if (!scanOthers) return;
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
      for (const watch of this.watches.values()) {
        if (watch.pending === undefined) continue;
        if (watch.provider && fastHistory(watch.provider)) fastDelay = FAST_SETTLE_MS;
        else this.nextOtherScan = Math.min(this.nextOtherScan, Date.now() + SETTLE_MS);
      }
      this.schedule(Math.min(fastDelay, Math.max(350, this.nextOtherScan - Date.now())));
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
    // Do not hydrate the entire archive at startup. Opening a conversation
    // still checks older revisions including any missed while the host was off.
    if (!watch.readers && !sending && stamp < this.startedAt) return;
    if (stamp <= (watch.applied ?? 0)) {
      watch.pending = undefined;
      return;
    }
    // A writer may still be streaming. Require the same change twice, then
    // let the adapter replay a complete turn before advancing the cursor.
    watch.provider = target.provider;
    const settle = fastHistory(target.provider) ? FAST_SETTLE_MS : SETTLE_MS;
    if (!sending && (watch.pending !== stamp || Date.now() - stamp < settle)) {
      watch.pending = stamp;
      return;
    }
    watch.pending = undefined;
    if (await this.options.sync(target, current)) watch.applied = stamp;
  }
}
