import { router } from "expo-router";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useMemo, useState } from "react";
import { useAggregatedAgents, type AggregatedAgent } from "@/hooks/use-aggregated-agents";
import { useHosts } from "@/runtime/host-runtime";
import { buildHostAgentDetailRoute } from "@/utils/host-routes";

type Filter = "all" | "running" | "attention" | "idle";

function phaseLabel(agent: AggregatedAgent): string {
  if (agent.requiresAttention || agent.pendingPermissionCount > 0) return "Needs attention";
  if (agent.turn.phase !== "idle") return "Working";
  return "Idle";
}

function AgentCard({ agent, wide }: { agent: AggregatedAgent; wide: boolean }) {
  const attention = agent.requiresAttention || (agent.pendingPermissionCount ?? 0) > 0;
  const working = agent.turn.phase !== "idle";
  const statusColor = attention ? "#F4B860" : working ? "#64D6A2" : "#8A95A5";
  const title = agent.title?.trim() || "Untitled agent";
  const provider = String(agent.provider).replace(/[_-]/g, " ");
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(buildHostAgentDetailRoute(agent.serverId, agent.id, agent.workspaceId))}
      style={({ pressed }) => [styles.agentCard, wide && styles.agentCardWide, pressed && styles.pressed]}
    >
      <View style={styles.cardTop}>
        <View style={styles.providerMark}><Text style={styles.providerMarkText}>{provider.slice(0, 1).toUpperCase()}</Text></View>
        <View style={styles.cardHeading}>
          <Text numberOfLines={1} style={styles.agentTitle}>{title}</Text>
          <Text numberOfLines={1} style={styles.agentMeta}>{provider} · {agent.serverLabel}</Text>
        </View>
        <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
      </View>
      <View style={styles.cardBottom}>
        <Text style={[styles.statusLabel, { color: statusColor }]}>{phaseLabel(agent)}</Text>
        {attention ? <Text style={styles.attentionCount}>{agent.pendingPermissionCount ?? 0} approvals</Text> : null}
        <Text numberOfLines={1} style={styles.pathLabel}>{agent.cwd}</Text>
      </View>
    </Pressable>
  );
}

function HostPill({ label, serverId }: { label: string; serverId: string }) {
  return <View style={styles.hostPill}><View style={styles.onlineDot} /><Text style={styles.hostLabel}>{label || serverId}</Text></View>;
}

export default function ControlCenterScreen() {
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const { agents, isLoading, refreshAll } = useAggregatedAgents();
  const hosts = useHosts();
  const [filter, setFilter] = useState<Filter>("all");
  const counts = useMemo(() => ({
    running: agents.filter((agent) => agent.turn.phase !== "idle").length,
    attention: agents.filter((agent) => agent.requiresAttention || (agent.pendingPermissionCount ?? 0) > 0).length,
    idle: agents.filter((agent) => agent.turn.phase === "idle" && !agent.requiresAttention).length,
  }), [agents]);
  const visibleAgents = useMemo(() => agents.filter((agent) => {
    if (filter === "running") return agent.turn.phase !== "idle";
    if (filter === "attention") return agent.requiresAttention || (agent.pendingPermissionCount ?? 0) > 0;
    if (filter === "idle") return agent.turn.phase === "idle" && !agent.requiresAttention;
    return true;
  }), [agents, filter]);

  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: "All agents", count: agents.length },
    { id: "running", label: "Working", count: counts.running },
    { id: "attention", label: "Needs attention", count: counts.attention },
    { id: "idle", label: "Idle", count: counts.idle },
  ];

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>MOODYTIGER · AGENT OS</Text>
            <Text style={styles.title}>Command Center</Text>
            <Text style={styles.subtitle}>One place to see and steer every agent running on your machines.</Text>
          </View>
          <Pressable onPress={refreshAll} style={({ pressed }) => [styles.refreshButton, pressed && styles.pressed]}>
            <Text style={styles.refreshText}>↻  Refresh</Text>
          </Pressable>
        </View>

        <View style={styles.metrics}>
          <Metric label="TOTAL AGENTS" value={String(agents.length)} detail="Across connected hosts" />
          <Metric label="WORKING" value={String(counts.running)} detail="Actively processing" accent="#64D6A2" />
          <Metric label="NEEDS ATTENTION" value={String(counts.attention)} detail="Approvals or intervention" accent="#F4B860" />
          <Metric label="CONNECTED HOSTS" value={String(hosts.length)} detail="Registered machines" />
        </View>

        <View style={styles.sectionHeader}>
          <View><Text style={styles.sectionTitle}>Your agents</Text><Text style={styles.sectionHint}>Live directory · select an agent to open its workspace</Text></View>
          <View style={styles.hostStrip}>{hosts.slice(0, 3).map((host) => <HostPill key={host.serverId} label={host.label} serverId={host.serverId} />)}</View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {filters.map((item) => (
            <Pressable key={item.id} onPress={() => setFilter(item.id)} style={[styles.filterChip, filter === item.id && styles.filterChipActive]}>
              <Text style={[styles.filterText, filter === item.id && styles.filterTextActive]}>{item.label}</Text>
              <Text style={[styles.filterCount, filter === item.id && styles.filterTextActive]}>{item.count}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {isLoading && agents.length === 0 ? (
          <View style={styles.empty}><Text style={styles.emptyTitle}>Loading your agents</Text><Text style={styles.emptyHint}>Connecting to your hosts and syncing the live directory…</Text></View>
        ) : visibleAgents.length === 0 ? (
          <View style={styles.empty}><Text style={styles.emptyTitle}>{agents.length === 0 ? "No agents yet" : "Nothing in this view"}</Text><Text style={styles.emptyHint}>{agents.length === 0 ? "Connect a host and start an agent. Its live status will appear here." : "Try another status filter."}</Text></View>
        ) : (
          <View style={styles.agentGrid}>{visibleAgents.map((agent) => <AgentCard key={agent.serverId + ":" + agent.id} agent={agent} wide={wide} />)}</View>
        )}

        <View style={styles.footerNote}><Text style={styles.footerNoteText}>Remote-first workspace · agent processes remain on their host machines</Text></View>
      </ScrollView>
    </View>
  );
}

function Metric({ label, value, detail, accent = "#E8EDF3" }: { label: string; value: string; detail: string; accent?: string }) {
  return <View style={styles.metricCard}><Text style={styles.metricLabel}>{label}</Text><Text style={[styles.metricValue, { color: accent }]}>{value}</Text><Text style={styles.metricDetail}>{detail}</Text></View>;
}

const styles = {
  screen: { flex: 1, backgroundColor: "#0B1017" },
  content: { padding: 28, paddingBottom: 56, maxWidth: 1440, width: "100%", alignSelf: "center" as const },
  header: { flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const, gap: 20, marginBottom: 28 },
  headerCopy: { flex: 1 },
  eyebrow: { color: "#77CDA4", fontSize: 11, fontWeight: "700" as const, letterSpacing: 2, marginBottom: 10 },
  title: { color: "#F3F6FA", fontSize: 32, fontWeight: "700" as const, letterSpacing: -0.8 },
  subtitle: { color: "#8995A5", fontSize: 14, marginTop: 8 },
  refreshButton: { borderWidth: 1, borderColor: "#293545", backgroundColor: "#141D28", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 11 },
  refreshText: { color: "#DCE5EF", fontSize: 13, fontWeight: "600" as const },
  metrics: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 12, marginBottom: 34 },
  metricCard: { flexGrow: 1, flexBasis: 160, minWidth: 145, backgroundColor: "#121B26", borderColor: "#202D3B", borderWidth: 1, borderRadius: 16, padding: 18 },
  metricLabel: { color: "#8290A1", fontSize: 10, fontWeight: "700" as const, letterSpacing: 1.1 },
  metricValue: { fontSize: 30, fontWeight: "700" as const, marginTop: 12 },
  metricDetail: { color: "#718094", fontSize: 11, marginTop: 5 },
  sectionHeader: { flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const, flexWrap: "wrap" as const, gap: 14, marginBottom: 16 },
  sectionTitle: { color: "#F1F5F9", fontSize: 19, fontWeight: "700" as const },
  sectionHint: { color: "#7E8B9B", fontSize: 12, marginTop: 5 },
  hostStrip: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8 },
  hostPill: { flexDirection: "row" as const, alignItems: "center" as const, gap: 7, backgroundColor: "#111A24", borderWidth: 1, borderColor: "#263544", borderRadius: 20, paddingHorizontal: 11, paddingVertical: 7 },
  onlineDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#64D6A2" },
  hostLabel: { color: "#B9C5D2", fontSize: 11 },
  filters: { flexDirection: "row" as const, gap: 8, paddingBottom: 18 },
  filterChip: { flexDirection: "row" as const, alignItems: "center" as const, gap: 9, borderRadius: 20, borderWidth: 1, borderColor: "#273545", backgroundColor: "#111A24", paddingHorizontal: 13, paddingVertical: 8 },
  filterChipActive: { backgroundColor: "#173D30", borderColor: "#2C7556" },
  filterText: { color: "#9AA7B6", fontSize: 12, fontWeight: "600" as const },
  filterTextActive: { color: "#A6E6C4" },
  filterCount: { color: "#6F7D8D", fontSize: 11 },
  agentGrid: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 12 },
  agentCard: { width: "100%" as const, minWidth: 0, backgroundColor: "#121B26", borderWidth: 1, borderColor: "#263545", borderRadius: 16, padding: 16, marginBottom: 0 },
  agentCardWide: { width: "48%" as const, flexGrow: 1, flexBasis: 340 },
  pressed: { opacity: 0.76, transform: [{ scale: 0.99 }] },
  cardTop: { flexDirection: "row" as const, alignItems: "center" as const, gap: 11 },
  providerMark: { width: 36, height: 36, borderRadius: 11, backgroundColor: "#1C2D3B", alignItems: "center" as const, justifyContent: "center" as const },
  providerMarkText: { color: "#A7D9C0", fontWeight: "700" as const, fontSize: 15 },
  cardHeading: { flex: 1 },
  agentTitle: { color: "#EAF0F6", fontSize: 14, fontWeight: "650" as const },
  agentMeta: { color: "#8392A3", fontSize: 11, marginTop: 4, textTransform: "capitalize" as const },
  statusDot: { width: 9, height: 9, borderRadius: 5 },
  cardBottom: { flexDirection: "row" as const, alignItems: "center" as const, flexWrap: "wrap" as const, gap: 9, marginTop: 18 },
  statusLabel: { fontSize: 11, fontWeight: "700" as const },
  attentionCount: { color: "#F4B860", fontSize: 10 },
  pathLabel: { color: "#647386", fontSize: 10, flex: 1, textAlign: "right" as const },
  empty: { backgroundColor: "#121B26", borderWidth: 1, borderColor: "#263545", borderRadius: 16, padding: 30, alignItems: "center" as const, marginTop: 4 },
  emptyTitle: { color: "#EAF0F6", fontSize: 16, fontWeight: "700" as const },
  emptyHint: { color: "#8794A4", fontSize: 12, textAlign: "center" as const, marginTop: 8, maxWidth: 480, lineHeight: 19 },
  footerNote: { borderTopWidth: 1, borderTopColor: "#202C39", marginTop: 32, paddingTop: 16 },
  footerNoteText: { color: "#617083", fontSize: 11 },
};
