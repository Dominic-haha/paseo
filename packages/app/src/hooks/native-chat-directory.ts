import type { RecentProviderSessionDescriptorPayload as NativeChat } from "@getpaseo/protocol/messages";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { AggregatedAgent } from "./use-aggregated-agents";

// Row identities are local to the directory. They are never valid RPC targets.
export function nativeKey(provider: string, handle: string) {
  return JSON.stringify(["native", provider, handle]);
}

export async function readNativeChats(
  client: Pick<DaemonClient, "fetchRecentProviderSessions">,
  signal: AbortSignal,
) {
  const entries = new Map<string, NativeChat>();
  const failed = new Set<string>();
  let offset = 0;
  for (;;) {
    if (signal.aborted) throw new Error("History read cancelled");
    const page = await client.fetchRecentProviderSessions({ catalogOffset: offset, limit: 200 });
    if (signal.aborted) throw new Error("History read cancelled");
    for (const error of page.providerErrors ?? []) failed.add(error.provider);
    for (const chat of page.entries)
      entries.set(nativeKey(chat.providerId, chat.providerHandleId), chat);
    if (page.nextCatalogOffset === undefined) break;
    if (page.nextCatalogOffset <= offset || !page.entries.length)
      throw new Error("Invalid history page");
    offset = page.nextCatalogOffset;
  }
  return { entries, failed };
}

// The host may return a fast first page while slower providers finish scanning.
// Publish that preview immediately, then join the scan once. Persistent errors
// must not put a host into a tight polling loop.
export async function refreshNativeChats(
  client: Pick<DaemonClient, "fetchRecentProviderSessions">,
  signal: AbortSignal,
  publish: (catalog: Awaited<ReturnType<typeof readNativeChats>>) => void,
  canFollowUp: () => boolean,
) {
  const first = await readNativeChats(client, signal);
  if (signal.aborted) return;
  publish(first);
  if (!first.failed.size || signal.aborted || !canFollowUp()) return;
  const complete = await readNativeChats(client, signal);
  if (!signal.aborted) publish(complete);
}

export function nativeTask(
  chat: NativeChat,
  serverId: string,
  serverLabel: string,
): AggregatedAgent {
  const time = new Date(chat.lastActivityAt);
  return {
    serverId,
    serverLabel,
    id: nativeKey(chat.providerId, chat.providerHandleId),
    provider: chat.providerId,
    native: chat,
    title: chat.title?.trim() || chat.firstPromptPreview?.trim() || null,
    cwd: chat.cwd,
    labels: {},
    createdAt: time,
    lastActivityAt: time,
    status: "closed",
    turn: { phase: "idle", cancellationRequestId: null },
  };
}
