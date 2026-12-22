import { router } from "expo-router";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import PanelRight from "lucide-react-native/icons/panel-right";
import Plus from "lucide-react-native/icons/plus";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import { memo, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, type LayoutChangeEvent, ScrollView, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { MenuHeader } from "@/components/headers/menu-header";
import { useProviderIcon } from "@/components/provider-icons";
import { Button } from "@/components/ui/button";
import { TOUCH_TARGET } from "@/components/ui/control-geometry";
import { DensityIcon } from "@/components/ui/density-icon";
import { PressHighlight } from "@/components/ui/press-highlight";
import { SearchField } from "@/components/ui/search-field";
import { useIsCompactFormFactor } from "@/constants/layout";
import {
  getStatusBucketLabel,
  STATUS_BUCKET_ORDER,
  type StatusBucket,
} from "@/hooks/sidebar-status-view-model";
import {
  type AggregatedAgentsResult,
  type AggregatedAgent,
  type HostDirectory,
} from "@/hooks/use-aggregated-agents";
import { useCompactTimeAgo } from "@/hooks/use-time-ago";
import { useAddHost } from "@/hosts/add-host";
import { buildNewWorkspaceRoute, buildSettingsSectionRoute } from "@/utils/host-routes";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { buildControlCenter, directoryState } from "./control-center-model";

function openAgent(agent: AggregatedAgent) {
  navigateToAgent({ serverId: agent.serverId, agentId: agent.id, asTab: true });
}

interface AgentRow {
  agent: AggregatedAgent;
  bucket: StatusBucket;
}

function agentKey({ agent }: AgentRow) {
  return JSON.stringify([agent.serverId, agent.id]);
}

function renderAgent({ item }: { item: AgentRow }) {
  return <AgentCard agent={item.agent} bucket={item.bucket} />;
}

const AgentCard = memo(function AgentCard({ agent, bucket }: AgentRow) {
  const { t } = useTranslation();
  const icon = useProviderIcon(agent.provider, agent.serverId);
  const time = useCompactTimeAgo(agent.lastActivityAt);
  const open = useCallback(() => openAgent(agent), [agent]);
  const project = agent.projectPlacement?.projectName || agent.cwd;
  return (
    <PressHighlight
      accessibilityRole="button"
      testID={`control-agent-${agent.serverId}-${agent.id}`}
      onPress={open}
      style={styles.card}
      highlightStyle={styles.selected}
    >
      <DensityIcon icon={icon} size="md" color="foreground" />
      <View style={styles.copy}>
        <Text style={styles.title} numberOfLines={1}>
          {agent.title?.trim() || t("schedules.untitledAgent")}
        </Text>
        <Text style={styles.muted} numberOfLines={1}>
          {agent.provider} · {agent.serverLabel}
        </Text>
        <Text style={styles.muted} numberOfLines={1} ellipsizeMode="middle">
          {project}
        </Text>
      </View>
      <View style={styles.trailing}>
        <Text style={[styles.label, styles[bucket]]}>
          {getStatusBucketLabel(bucket, t)}
          {(agent.pendingPermissionCount ?? 0) > 0 ? ` · ${agent.pendingPermissionCount}` : ""}
        </Text>
        <Text style={styles.muted}>{time}</Text>
      </View>
      <DensityIcon icon={ChevronRight} size="sm" color="foregroundMuted" />
    </PressHighlight>
  );
});

function manageHosts() {
  router.push(buildSettingsSectionRoute("hosts"));
}

function HostOptions({
  hosts,
  online,
  selected,
  onSelect,
  side,
}: {
  hosts: HostDirectory[];
  online: number;
  selected: string | null;
  onSelect: (id: string | null) => void;
  side: boolean;
}) {
  const { t } = useTranslation();
  const showAll = useCallback(() => onSelect(null), [onSelect]);
  return (
    <ScrollView
      horizontal={!side}
      keyboardShouldPersistTaps="handled"
      style={side ? styles.sideScroll : styles.strip}
      contentContainerStyle={side ? styles.stack : styles.row}
    >
      <Button
        variant={selected === null ? "secondary" : "ghost"}
        aria-selected={selected === null}
        onPress={showAll}
        style={styles.hostButton}
      >
        {t("controlCenter.allHosts")} · {t("common.connectionStatus.online")} {online}/
        {hosts.length}
      </Button>
      {hosts.map((host) => (
        <HostOption
          key={host.serverId}
          host={host}
          side={side}
          active={selected === host.serverId}
          onSelect={onSelect}
        />
      ))}
      <Button variant="outline" onPress={manageHosts}>
        {t("settings.manageHosts")}
      </Button>
    </ScrollView>
  );
}

function HostOption({
  host,
  side,
  active,
  onSelect,
}: {
  host: HostDirectory;
  side: boolean;
  active: boolean;
  onSelect: (value: string | null) => void;
}) {
  const { t } = useTranslation();
  const state = directoryState(host);
  const label =
    state === "syncError" || state === "syncing"
      ? t(`controlCenter.${state}`)
      : t(`common.connectionStatus.${state}`);
  const selectHost = useCallback(
    () => onSelect(active ? null : host.serverId),
    [active, onSelect, host.serverId],
  );
  return (
    <PressHighlight
      testID={`control-host-${host.serverId}`}
      accessibilityRole="button"
      aria-selected={active}
      onPress={selectHost}
      style={[styles.host, !side && styles.inlineHost, active && styles.selected]}
      highlightStyle={styles.selected}
    >
      <Text style={styles.label} numberOfLines={1}>
        {host.label}
      </Text>
      <Text
        style={[
          styles.muted,
          host.connectionStatus === "online" && styles.running,
          (state === "syncing" || state === "connecting") && styles.waiting,
          (state === "syncError" || state === "error") && styles.failed,
        ]}
      >
        {label}
      </Text>
    </PressHighlight>
  );
}

function StatusOption({
  status,
  active,
  count,
  onSelect,
}: {
  status: StatusBucket | null;
  active: boolean;
  count: number;
  onSelect: (value: StatusBucket | null) => void;
}) {
  const { t } = useTranslation();
  const selectStatus = useCallback(
    () => onSelect(active ? null : status),
    [active, status, onSelect],
  );
  return (
    <PressHighlight
      accessibilityRole="button"
      aria-selected={active}
      testID={`control-filter-${status ?? "all"}`}
      onPress={selectStatus}
      highlightStyle={styles.selected}
      style={[styles.metric, active && styles.selected, active && styles.activeMetric]}
    >
      <Text style={[styles.count, status && styles[status]]}>{count}</Text>
      <Text style={styles.label}>
        {status ? getStatusBucketLabel(status, t) : t("controlCenter.allAgents")}
      </Text>
    </PressHighlight>
  );
}

export function ControlCenterScreen({
  agents,
  directories,
  isLoading,
  refreshAll,
}: Pick<AggregatedAgentsResult, "agents" | "directories" | "isLoading" | "refreshAll">) {
  const { t } = useTranslation();
  const compact = useIsCompactFormFactor();
  const addHost = useAddHost();
  const [query, setQuery] = useState("");
  const [serverId, setServerId] = useState<string | null>(null);
  const [bucket, setBucket] = useState<StatusBucket | null>(null);
  const [width, setWidth] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const model = useMemo(
    () => buildControlCenter(directories, agents, { query, serverId, bucket }),
    [directories, agents, query, serverId, bucket],
  );
  const { empty, selected, online, total, counts, rows } = model;
  const showToggle = width >= 840 && !compact && directories.length > 0;
  const side = showToggle && !collapsed;
  const showActionLabel = width >= 600 && !compact;
  const canCreate = selected ? selected.connectionStatus === "online" : online > 0;
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width),
    [],
  );
  const toggleHosts = useCallback(() => setCollapsed((value) => !value), []);
  const createWorkspace = useCallback(
    () => router.push(buildNewWorkspaceRoute({ serverId: selected?.serverId })),
    [selected?.serverId],
  );
  const openMatch = useCallback(() => {
    if (rows.length === 1) openAgent(rows[0].agent);
  }, [rows]);
  const clearFilters = useCallback(() => {
    setQuery("");
    setBucket(null);
    setServerId(null);
  }, []);
  const hostOptions = useMemo(
    () =>
      directories.length ? (
        <HostOptions
          hosts={directories}
          selected={selected?.serverId ?? null}
          online={online}
          side={side}
          onSelect={setServerId}
        />
      ) : null,
    [directories, selected?.serverId, online, side],
  );
  const actions = useMemo(
    () => (
      <View style={styles.row}>
        {directories.length > 0 ? (
          <Button
            variant="ghost"
            leftIcon={RefreshCw}
            accessibilityLabel={t("controlCenter.refresh")}
            onPress={refreshAll}
            loading={isLoading}
            disabled={!online}
          />
        ) : null}
        {showToggle ? (
          <Button
            variant="ghost"
            leftIcon={PanelRight}
            accessibilityLabel={t("sidebar.actions.hosts")}
            aria-expanded={side}
            onPress={toggleHosts}
          />
        ) : null}
        {canCreate ? (
          <Button
            variant="default"
            leftIcon={Plus}
            accessibilityLabel={t("sidebar.actions.newWorkspace")}
            onPress={createWorkspace}
          >
            {showActionLabel ? t("sidebar.actions.newWorkspace") : null}
          </Button>
        ) : null}
      </View>
    ),
    [
      directories.length,
      t,
      refreshAll,
      isLoading,
      online,
      showToggle,
      side,
      toggleHosts,
      canCreate,
      createWorkspace,
      showActionLabel,
    ],
  );

  const header = useMemo(
    () => (
      <View style={styles.stack}>
        {!side ? hostOptions : null}
        {directories.length > 0 ? (
          <>
            <View style={styles.row}>
              <SearchField
                value={query}
                onChangeText={setQuery}
                placeholder={t("controlCenter.search")}
                clearAccessibilityLabel={t("shell.commandCenter.clearSearch")}
                clearOnEscape
                fullWidth
                variant="card"
                onSubmitEditing={openMatch}
              />
            </View>
            <ScrollView
              horizontal
              style={styles.strip}
              contentContainerStyle={styles.row}
              keyboardShouldPersistTaps="handled"
            >
              {[null, ...STATUS_BUCKET_ORDER].map((status) => (
                <StatusOption
                  key={status ?? "all"}
                  status={status}
                  active={status === bucket}
                  count={status ? counts[status] : total}
                  onSelect={setBucket}
                />
              ))}
            </ScrollView>
          </>
        ) : null}
      </View>
    ),
    [side, hostOptions, directories.length, query, t, openMatch, bucket, counts, total],
  );

  const emptyView = useMemo(
    () =>
      empty ? (
        <View style={styles.empty}>
          <Text style={styles.title}>
            {empty === "noMatches"
              ? t("shell.commandCenter.noMatches")
              : t(`controlCenter.${empty}`)}
          </Text>
          {empty === "noMatches" ? (
            <Button onPress={clearFilters}>{t("controlCenter.clear")}</Button>
          ) : null}
          {empty === "syncError" ? (
            <Button onPress={refreshAll} loading={isLoading}>
              {t("schedules.retry")}
            </Button>
          ) : null}
          {empty === "noHosts" ? (
            <Button variant="default" leftIcon={Plus} onPress={addHost}>
              {t("settings.addHost")}
            </Button>
          ) : null}
        </View>
      ) : null,
    [empty, t, clearFilters, isLoading, refreshAll, addHost],
  );
  return (
    <View style={styles.screen} onLayout={onLayout}>
      <MenuHeader
        title={showToggle ? `MoodyTiger · ${t("controlCenter.title")}` : t("controlCenter.title")}
        rightContent={actions}
      />
      <View style={styles.body}>
        <FlatList
          style={styles.list}
          contentContainerStyle={styles.content}
          data={rows}
          ListHeaderComponent={header}
          keyboardShouldPersistTaps="handled"
          keyExtractor={agentKey}
          renderItem={renderAgent}
          ListEmptyComponent={emptyView}
        />
        {side ? (
          <View testID="control-host-panel" style={styles.side}>
            <View style={styles.sideHeader}>
              <Text style={styles.title}>{t("sidebar.actions.hosts")}</Text>
              <Button
                variant="ghost"
                leftIcon={Plus}
                accessibilityLabel={t("settings.addHost")}
                onPress={addHost}
              />
            </View>
            {hostOptions}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  screen: { flex: 1, backgroundColor: theme.colors.surface0 },
  body: { flex: 1, flexDirection: "row", minHeight: 0 },
  list: { flex: 1, minWidth: 0 },
  content: {
    width: "100%",
    maxWidth: 1080,
    alignSelf: "center",
    padding: theme.spacing[4],
    paddingBottom: theme.spacing[8],
    gap: theme.spacing[2],
  },
  stack: { gap: theme.spacing[3] },
  row: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  strip: { flexGrow: 0 },
  side: {
    width: 288,
    backgroundColor: theme.colors.surface1,
    borderStartWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing[4],
    gap: theme.spacing[3],
  },
  sideHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sideScroll: { flex: 1 },
  hostButton: { minHeight: TOUCH_TARGET },
  host: {
    minHeight: TOUCH_TARGET,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    gap: theme.spacing[1],
    borderRadius: theme.borderRadius.lg,
    justifyContent: "center",
  },
  inlineHost: { maxWidth: 220 },
  metric: {
    borderRadius: theme.borderRadius.lg,
    minWidth: 96,
    minHeight: TOUCH_TARGET,
    paddingVertical: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: theme.spacing[1],
  },
  activeMetric: { borderColor: theme.colors.accent },
  selected: { backgroundColor: theme.colors.surfaceSelected },
  count: {
    fontSize: theme.fontSize["2xl"],
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  title: {
    fontSize: theme.fontSize.content,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foreground,
  },
  label: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foreground,
    fontWeight: theme.fontWeight.medium,
  },
  muted: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  running: { color: theme.colors.statusSuccess },
  waiting: { color: theme.colors.statusWarning },
  failed: { color: theme.colors.statusDanger },
  needs_input: { color: theme.colors.statusWarning },
  attention: { color: theme.colors.statusWarning },
  done: { color: theme.colors.foregroundMuted },
  card: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: theme.borderRadius.xl,
    backgroundColor: theme.colors.surface1,
    borderColor: theme.colors.border,
    borderWidth: 1,
    padding: theme.spacing[3],
    gap: theme.spacing[3],
  },
  copy: { flex: 1, minWidth: 0, gap: theme.spacing[1] },
  trailing: { maxWidth: "40%", alignItems: "flex-end", gap: theme.spacing[2] },
  empty: { padding: theme.spacing[6], gap: theme.spacing[3], alignItems: "center" },
}));
