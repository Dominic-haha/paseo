import type { RecentProviderSessionDescriptorPayload } from "@getpaseo/protocol/messages";
import { useNativeChats } from "./use-native-chats";
import { nativeKey, nativeTask } from "./native-chat-directory";
import { useMemo, useCallback, useRef, useSyncExternalStore } from "react";
import equal from "fast-deep-equal";
import { useShallow } from "zustand/shallow";
import { useSessionStore } from "@/stores/session-store";
import type { AgentDirectoryEntry } from "@/types/agent-directory";
import type { Agent } from "@/stores/session-store";
import { DirectoryRefreshSupersededError } from "@/runtime/directory-sync";
import {
  getHostRuntimeStore,
  isHostRuntimeConnected,
  useHosts,
  type HostRuntimeSnapshot,
} from "@/runtime/host-runtime";
import { useAllDirectoryDemand } from "./use-directory-demand";

export interface AggregatedAgent extends AgentDirectoryEntry {
  native?: RecentProviderSessionDescriptorPayload;
  serverId: string;
  serverLabel: string;
}

export interface HostDirectory extends Pick<
  HostRuntimeSnapshot,
  "serverId" | "connectionStatus" | "agentDirectoryStatus"
> {
  label: string;
}

export interface AggregatedAgentsResult {
  historyPartial?: boolean;
  directories: HostDirectory[];
  agents: AggregatedAgent[];
  isLoading: boolean;
  isInitialLoad: boolean;
  isRevalidating: boolean;
  refreshAll: () => void;
}

const NO_AGENT_MAPS: Record<string, Map<string, Agent> | undefined> = Object.freeze({});
const NO_AGENTS: AggregatedAgent[] = [];

export function useAggregatedAgents(options?: {
  includeArchived?: boolean;
  includeNative?: boolean;
  demand?: boolean;
}): AggregatedAgentsResult {
  const daemons = useHosts();
  const runtime = getHostRuntimeStore();
  const includeArchived = options?.includeArchived ?? false;
  const demand = options?.demand ?? true;
  const native = useNativeChats((state) => (demand && options?.includeNative ? state : null));
  const serverIds = useMemo(() => daemons.map((daemon) => daemon.serverId), [daemons]);
  useAllDirectoryDemand({ serverIds, enabled: demand });
  const runtimeVersion = useSyncExternalStore(
    (onStoreChange) => runtime.subscribeAll(onStoreChange),
    () => runtime.getVersion(),
    () => runtime.getVersion(),
  );

  // The caller has said it does not need the directory, so stay off the agent maps entirely:
  // every map change otherwise re-renders this hook and rebuilds the whole list for a surface
  // that is not on screen (the command center while it is closed).
  const sessionAgents = useSessionStore(
    useShallow((state) => {
      if (!demand) {
        return NO_AGENT_MAPS;
      }
      const result: Record<string, Map<string, Agent> | undefined> = {};
      for (const [serverId, session] of Object.entries(state.sessions)) {
        result[serverId] = session.agents;
      }
      return result;
    }),
  );

  const refreshAll = useCallback(() => {
    if (!demand) return;
    for (const serverId of serverIds) {
      if (!isHostRuntimeConnected(runtime.getSnapshot(serverId))) continue;
      void runtime.refreshDirectories(serverId).catch((error: unknown) => {
        // HostRuntime publishes the per-host failure. A replacement connection owns its own sync.
        if (error instanceof DirectoryRefreshSupersededError) return;
        console.warn("[AgentDirectory] Unable to refresh a connected host");
      });
    }
  }, [demand, runtime, serverIds]);

  // Keyed by "serverId:agentId" — reuse the previous AggregatedAgent object when
  // none of its fields changed, so downstream memo/shallow comparisons can bail early.
  const prevAgentsRef = useRef<Map<string, AggregatedAgent>>(new Map());
  // Preserved sorted array — returned as-is when every element kept its identity
  // and order, so callers using reference equality skip re-renders entirely.
  const prevSortedRef = useRef<AggregatedAgent[]>([]);

  const result = useMemo(() => {
    // runtimeVersion is referenced so the memo recomputes when runtime state changes.
    void runtimeVersion;
    if (!demand) {
      prevAgentsRef.current = new Map();
      prevSortedRef.current = NO_AGENTS;
      return {
        agents: NO_AGENTS,
        directories: [],
        isLoading: false,
        isInitialLoad: false,
        isRevalidating: false,
      };
    }
    const allAgents: AggregatedAgent[] = [];
    const serverLabelById = new Map(
      daemons.map((daemon) => [daemon.serverId, daemon.label] as const),
    );

    // Derive agent directory from all sessions
    for (const [serverId, agents] of Object.entries(sessionAgents)) {
      if (!agents || agents.size === 0) {
        continue;
      }
      const serverLabel = serverLabelById.get(serverId) ?? serverId;
      for (const agent of agents.values()) {
        if (agent.background || (!includeArchived && agent.archivedAt)) {
          continue;
        }
        const nextAgent: AggregatedAgent = {
          id: agent.id,
          serverId,
          serverLabel,
          title: agent.title ?? null,
          status: agent.status,
          backgroundWork: agent.backgroundWork,
          waitingOn: agent.waitingOn,
          turn: agent.turn,
          lastActivityAt: agent.lastActivityAt,
          cwd: agent.cwd,
          workspaceId: agent.workspaceId,
          provider: agent.provider,
          pendingPermissionCount: agent.pendingPermissions.length,
          requiresAttention: agent.requiresAttention,
          attentionReason: agent.attentionReason,
          attentionTimestamp: agent.attentionTimestamp,
          archivedAt: agent.archivedAt,
          createdAt: agent.createdAt,
          labels: agent.labels,
          projectPlacement: agent.projectPlacement,
        };
        const cacheKey = `${serverId}:${agent.id}`;
        const prev = prevAgentsRef.current.get(cacheKey);
        // Preserve object identity when fields are unchanged so callers can use
        // reference equality (useShallow, memo) to skip re-renders.
        allAgents.push(prev !== undefined && equal(prev, nextAgent) ? prev : nextAgent);
      }
    }

    appendNativeChats(allAgents, native, sessionAgents, serverLabelById);
    // Sort by: running agents first, then by most recent activity
    allAgents.sort((left, right) => {
      const leftRunning = left.turn.phase !== "idle";
      const rightRunning = right.turn.phase !== "idle";
      if (leftRunning && !rightRunning) {
        return -1;
      }
      if (!leftRunning && rightRunning) {
        return 1;
      }
      const leftTime = left.lastActivityAt.getTime();
      const rightTime = right.lastActivityAt.getTime();
      return rightTime - leftTime;
    });

    // Update the identity cache for the next render pass.
    const nextCache = new Map<string, AggregatedAgent>();
    for (const agent of allAgents) {
      nextCache.set(`${agent.serverId}:${agent.id}`, agent);
    }
    prevAgentsRef.current = nextCache;

    // If every element kept its reference identity and the order is the same,
    // return the previous array so downstream reference comparisons can bail.
    const prevSorted = prevSortedRef.current;
    const stableAgents =
      allAgents.length === prevSorted.length &&
      allAgents.every((agent, i) => agent === prevSorted[i])
        ? prevSorted
        : allAgents;
    prevSortedRef.current = stableAgents;

    // Check if we have any cached data
    const hasAnyData = stableAgents.length > 0;

    // Align list loading with the runtime directory-sync machine.
    const directories = daemons.map(({ serverId, label }): HostDirectory => {
      const snapshot = runtime.getSnapshot(serverId);
      return {
        serverId,
        label: label || serverId,
        connectionStatus: snapshot?.connectionStatus ?? "connecting",
        agentDirectoryStatus: snapshot?.agentDirectoryStatus ?? "initial_loading",
      };
    });
    const isLoading = directories.some(
      ({ agentDirectoryStatus }) =>
        agentDirectoryStatus === "initial_loading" || agentDirectoryStatus === "revalidating",
    );
    const isInitialLoad = isLoading && !hasAnyData;
    const isRevalidating = isLoading && hasAnyData;

    return {
      agents: stableAgents,
      directories,
      isLoading,
      isInitialLoad,
      isRevalidating,
    };
  }, [daemons, demand, includeArchived, runtime, runtimeVersion, sessionAgents, native]);

  return {
    ...result,
    refreshAll,
    historyPartial: native ? Array.from(native.values()).some((c) => c.partial) : false,
  };
}

function appendNativeChats(
  allAgents: AggregatedAgent[],
  native: ReadonlyMap<string, import("./use-native-chats").Catalog> | null,
  sessionAgents: Record<string, Map<string, Agent> | undefined>,
  serverLabelById: ReadonlyMap<string, string>,
) {
  for (const [serverId, catalog] of native ?? []) {
    const label = serverLabelById.get(serverId);
    if (!label) continue;
    const linked = new Set<string>();
    for (const agent of sessionAgents[serverId]?.values() ?? []) {
      if (agent.persistence) {
        linked.add(nativeKey(agent.provider, agent.persistence.sessionId));
        if (agent.persistence.nativeHandle)
          linked.add(nativeKey(agent.provider, agent.persistence.nativeHandle));
      }
    }
    for (const [id, entry] of catalog.entries) {
      if (!linked.has(id)) allAgents.push(nativeTask(entry, serverId, label));
    }
  }
}
