import { providerTitle } from "@/components/sidebar/agent-task-model";
import type { AggregatedAgent, HostDirectory } from "@/hooks/use-aggregated-agents";
import { deriveSidebarStateBucket, type SidebarStateBucket } from "@/utils/sidebar-agent-state";

interface Filters {
  serverId: string | null;
  bucket: SidebarStateBucket | null;
  query: string;
}

export function directoryState(host: HostDirectory) {
  if (host.connectionStatus !== "online") return host.connectionStatus;
  switch (host.agentDirectoryStatus) {
    case "error_after_ready":
    case "error_before_first_success":
      return "syncError";
    case "ready":
      return "online";
    default:
      return "syncing";
  }
}

export function buildControlCenter(
  hosts: HostDirectory[],
  agents: AggregatedAgent[],
  filters: Filters,
) {
  const selected = hosts.find((host) => host.serverId === filters.serverId);
  const scope = selected ? [selected] : hosts;
  const online = hosts.filter((host) => host.connectionStatus === "online").length;
  // The session store retains agents across disconnects. Only use a host's last
  // successful directory while connected, including during a background refresh.
  const live = new Set(
    scope
      .filter(
        (host) =>
          host.connectionStatus === "online" &&
          (host.agentDirectoryStatus === "ready" || host.agentDirectoryStatus === "revalidating"),
      )
      .map((host) => host.serverId),
  );
  const rows: { agent: AggregatedAgent; bucket: SidebarStateBucket }[] = [];
  const counts: Record<SidebarStateBucket, number> = {
    running: 0,
    needs_input: 0,
    failed: 0,
    attention: 0,
    waiting: 0,
    done: 0,
  };
  const terms = filters.query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  let total = 0;
  let available = 0;
  for (const agent of agents) {
    if (!live.has(agent.serverId)) continue;
    available++;
    if (terms.length) {
      const search = [
        agent.title,
        agent.serverLabel,
        agent.provider,
        providerTitle(agent.provider),
        agent.projectPlacement?.projectName,
        agent.cwd,
      ]
        .join(" ")
        .toLowerCase();
      if (!terms.every((term) => search.includes(term))) continue;
    }
    const bucket = deriveSidebarStateBucket(agent);
    if (agent.native) {
      total++;
      if (!filters.bucket) rows.push({ agent, bucket });
      continue;
    }
    counts[bucket]++;
    total++;
    if (!filters.bucket || bucket === filters.bucket) rows.push({ agent, bucket });
  }

  function emptyState() {
    if (rows.length) return null;
    if (!hosts.length) return "noHosts";
    if (available) return "noMatches";
    const states = new Set(scope.map(directoryState));
    if (states.has("syncError")) return "syncError";
    if (states.has("syncing") || states.has("connecting")) return "syncing";
    if (!live.size) return "offline";
    return "noAgents";
  }

  return { online, selected, counts, total, rows, empty: emptyState() };
}

export const MAX_PANES = 4;
export const MIN_SPLIT_WIDTH = 720;

// Landscape phones can exceed the width of a portrait tablet.
export function canShowControlSplit(native: boolean, width: number, height: number) {
  return !native || (width >= MIN_SPLIT_WIDTH && Math.min(width, height) >= 600);
}

export interface PinnedAgent {
  key: string;
  serverId: string;
  agentId: string;
  title: string;
  host: string;
}

export interface SplitSelection {
  panes: PinnedAgent[];
  active: string;
}
export const emptySplit: SplitSelection = { panes: [], active: "" };

export function sessionKey(agent: AggregatedAgent) {
  return JSON.stringify([agent.serverId, agent.id]);
}

export function pinAgent(selection: SplitSelection, agent: AggregatedAgent): SplitSelection {
  const key = sessionKey(agent);
  if (selection.panes.some((pane) => pane.key === key)) return { ...selection, active: key };
  if (selection.panes.length >= MAX_PANES) return selection;
  return {
    panes: [
      ...selection.panes,
      {
        key,
        serverId: agent.serverId,
        agentId: agent.id,
        title: agent.title?.trim() || "",
        host: agent.serverLabel,
      },
    ],
    active: key,
  };
}

export function closePane(selection: SplitSelection, key: string): SplitSelection {
  const index = selection.panes.findIndex((pane) => pane.key === key);
  if (index < 0) return selection;
  const panes = selection.panes.filter((pane) => pane.key !== key);
  if (!panes.length) return emptySplit;
  const active =
    key === selection.active ? (panes[index] ?? panes[index - 1]).key : selection.active;
  return { panes, active };
}

// One flat group of keyed children preserves the native editor and transcript across reflows.
export function splitRects(width: number, height: number, count: number, ratio: number) {
  if (count < 2 || width < MIN_SPLIT_WIDTH || (count > 2 && height < 560)) return null;
  const left = Math.max(340, Math.min(width - 340, Math.round(width * ratio)));
  const top = Math.floor(height / 2);
  return Array.from({ length: count }, (_, index) => {
    const right = count === 3 ? index > 0 : index % 2 === 1;
    const stacked = count === 4 || (count === 3 && right);
    const rowHeight = stacked ? top : height;
    const bottom = stacked && index >= 2;
    return {
      left: right ? left : 0,
      top: bottom ? top : 0,
      width: right ? width - left : left,
      height: bottom ? height - top : rowHeight,
    };
  });
}
