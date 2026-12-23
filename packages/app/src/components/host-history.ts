import type {
  DaemonClient,
  FetchRecentProviderSessionEntry,
} from "@getpaseo/client/internal/daemon-client";
import type { AgentSnapshotPayload } from "@getpaseo/protocol/messages";
import type { Agent } from "@/stores/session-store";

export type HistoryAgent = Pick<
  Agent,
  | "id"
  | "serverId"
  | "title"
  | "provider"
  | "cwd"
  | "lastActivityAt"
  | "persistence"
  | "archivedAt"
  | "background"
  | "projectPlacement"
>;

export interface LinkedSession {
  agentId: string;
  provider: string;
  sessionId?: string;
}

export interface HistoryEntry extends FetchRecentProviderSessionEntry {
  linked?: LinkedSession;
}

export class HistoryActionError extends Error {}

export interface HostHistory {
  agents: ReadonlyMap<string, HistoryAgent>;
  resume: (target: LinkedSession, sync: boolean) => Promise<boolean>;
}

export function historyKey(entry: HistoryEntry) {
  return entry.linked
    ? JSON.stringify(["agent", entry.linked.agentId])
    : JSON.stringify(["provider", entry.providerId, entry.providerHandleId]);
}

function providerHandle({ persistence, id }: HistoryAgent) {
  return persistence?.nativeHandle || persistence?.sessionId || id;
}

// The directory owns linked chats. A cached provider listing may still contain
// their native handle, especially if the other device imported one moments ago.
export function mergeHostHistory(input: {
  serverId: string;
  agents: Iterable<HistoryAgent>;
  external: readonly FetchRecentProviderSessionEntry[];
  labels: ReadonlyMap<string, string>;
  query: string;
}): HistoryEntry[] {
  const handles = new Map<string, Set<string>>();
  const results: HistoryEntry[] = [];
  const terms = input.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  for (const agent of input.agents) {
    if (agent.serverId !== input.serverId || agent.archivedAt) continue;
    const { provider, persistence, cwd, title } = agent;
    const keys = handles.get(provider) ?? new Set<string>();
    handles.set(provider, keys);
    if (persistence?.sessionId) keys.add(persistence.sessionId);
    if (persistence?.nativeHandle) keys.add(persistence.nativeHandle);
    if (agent.background) continue;
    const providerLabel = input.labels.get(provider) ?? provider;
    const index = [provider, providerLabel, title, cwd, agent.projectPlacement?.projectName]
      .join(" ")
      .toLowerCase();
    if (!terms.every((term) => index.includes(term))) continue;
    results.push({
      providerId: provider,
      providerLabel,
      providerHandleId: providerHandle(agent),
      title,
      cwd,
      firstPromptPreview: null,
      lastPromptPreview: null,
      lastActivityAt: agent.lastActivityAt.toISOString(),
      linked: { agentId: agent.id, provider, sessionId: persistence?.sessionId },
    });
  }
  for (const entry of input.external) {
    if (!handles.get(entry.providerId)?.has(entry.providerHandleId)) results.push(entry);
  }
  return results.sort((a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt));
}

function canReload(agent: AgentSnapshotPayload, target: LinkedSession) {
  return (
    agent.id === target.agentId &&
    agent.provider === target.provider &&
    Boolean(target.sessionId) &&
    agent.persistence?.sessionId === target.sessionId &&
    !agent.archivedAt &&
    !agent.internal &&
    !agent.background &&
    !agent.providerUnavailable &&
    agent.status === "idle" &&
    !agent.activeTurn &&
    !agent.nextTurnPending &&
    !agent.pendingPermissions.length &&
    !agent.waitingOn &&
    !(agent.backgroundWork?.runningCount ?? agent.backgroundWork?.count)
  );
}

// Only a user-confirmed pull can reopen the native provider. Normal opens
// rely exclusively on the shared, subscribed timeline.
export async function pullProviderHistory(
  client: Pick<DaemonClient, "fetchAgent" | "refreshAgent">,
  target: LinkedSession,
): Promise<"blocked" | "diverged" | "refreshed"> {
  const live = await client.fetchAgent(target.agentId);
  if (!live || !canReload(live.agent, target)) return "blocked";
  const result = await client.refreshAgent(target.agentId);
  return result.historyDiverged ? "diverged" : "refreshed";
}
