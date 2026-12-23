import type { AggregatedAgent } from "@/hooks/use-aggregated-agents";
import type { SidebarStateBucket } from "@/utils/sidebar-agent-state";

export interface AgentTask {
  agent: AggregatedAgent;
  bucket: SidebarStateBucket;
}

export interface TaskGroup {
  kind: "group";
  key: string;
  provider: string;
  serverId: string;
  label: string;
  count: number;
  needsInput: boolean;
  collapsed: boolean;
}
export type TaskItem =
  | TaskGroup
  | { kind: "more"; key: string; provider: string; count: number; expanded: boolean }
  | { kind: "task"; key: string; row: AgentTask };

const names = new Map([
  ["codex", "Codex"],
  ["claude", "Claude Code"],
  ["opencode", "OpenCode"],
  ["pi", "Pi"],
  ["copilot", "GitHub Copilot"],
  ["antigravity", "Antigravity"],
  ["muse", "Muse Code"],
]);

export function providerTitle(provider: string) {
  return names.get(provider) ?? provider;
}

// The directory already orders active tasks first, then recent ones. Keep
// group positions stable when a reply changes the order within a group.
export function groupAgentTasks(
  rows: readonly AgentTask[],
  collapsedKeys: ReadonlySet<string>,
  filtered: boolean,
  expandedProviders?: ReadonlySet<string>,
): TaskItem[] {
  const groups = new Map<string, AgentTask[]>();
  for (const row of rows) {
    const provider = row.agent.provider;
    const members = groups.get(provider) ?? [];
    members.push(row);
    groups.set(provider, members);
  }
  const items: TaskItem[] = [];
  for (const provider of Array.from(groups.keys()).sort()) {
    const members = groups.get(provider)!;
    const key = "agent-provider:" + provider;
    const collapsed = !filtered && collapsedKeys.has(key);
    items.push({
      kind: "group",
      key,
      provider,
      serverId: members[0].agent.serverId,
      label: providerTitle(provider),
      count: members.length,
      needsInput: members.some((row) => row.bucket === "needs_input"),
      collapsed,
    });
    if (!collapsed) {
      const expanded = expandedProviders?.has(provider) ?? false;
      const preview = !filtered && expandedProviders && members.length > 6;
      for (const row of preview && !expanded ? members.slice(0, 6) : members) {
        items.push({ kind: "task", key: JSON.stringify([row.agent.serverId, row.agent.id]), row });
      }
      if (preview)
        items.push({ kind: "more", key: key + ":more", provider, count: members.length, expanded });
    }
  }
  return items;
}
