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
        agent.projectPlacement?.projectName,
        agent.cwd,
      ]
        .join(" ")
        .toLowerCase();
      if (!terms.every((term) => search.includes(term))) continue;
    }
    const bucket = deriveSidebarStateBucket(agent);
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
