import { isNative } from "@/constants/platform";
import { useViewportSnapshot } from "@/shell-layout/viewport-context";
import { isAgentOS } from "@/brand/mobile";
import { SplitIcon, SyncIcon, HistoryIcon } from "@/brand/icons";
import { useResolveChat } from "@/hooks/use-chat-actions";
import LayoutDashboard from "lucide-react-native/icons/layout-dashboard";
import Clock from "lucide-react-native/icons/clock";
import { useImportSession } from "@/hooks/use-import-session";
import { useSessionStore } from "@/stores/session-store";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { planTimelineResumeFetch } from "@/timeline/timeline-sync-plan";
import { useOptionalToast } from "@/contexts/toast-context";
import { router } from "expo-router";
import Check from "lucide-react-native/icons/check";
import Columns2 from "lucide-react-native/icons/columns-2";
import ListFilter from "lucide-react-native/icons/list-filter";
import { ControlCenterPanes } from "./control-center-panes";
import PanelRight from "lucide-react-native/icons/panel-right";
import Plus from "lucide-react-native/icons/plus";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import { memo, type ReactNode, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { type LayoutChangeEvent, ScrollView, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { MenuHeader } from "@/components/headers/menu-header";
import { AgentTaskList } from "@/components/sidebar/agent-task-list";
import { Button } from "@/components/ui/button";
import { TOUCH_TARGET } from "@/components/ui/control-geometry";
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
import { useActivityTime } from "@/hooks/use-activity-time";
import { useAddHost } from "@/hosts/add-host";
import { buildNewWorkspaceRoute, buildSettingsSectionRoute } from "@/utils/host-routes";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import {
  buildControlCenter,
  canShowControlSplit,
  directoryState,
  closePane,
  emptySplit,
  MAX_PANES,
  MIN_SPLIT_WIDTH,
  pinAgent,
  sessionKey,
} from "./control-center-model";

function openAgent(agent: AggregatedAgent) {
  navigateToAgent({
    serverId: agent.serverId,
    agentId: agent.id,
    workspaceId: agent.workspaceId,
    asTab: true,
  });
}

interface AgentRow {
  agent: AggregatedAgent;
  bucket: StatusBucket;
}

function agentKey({ agent }: AgentRow) {
  return sessionKey(agent);
}

const SplitButtonIcon = isAgentOS ? SplitIcon : Columns2;
const RAIL_WIDTH = 248;
const HOST_WIDTH = 288;
const COLUMN_RATIOS = [0.5, 0.6, 0.4];

function panelLayout(
  width: number,
  compact: boolean,
  split: boolean,
  railCollapsed: boolean,
  choosing: boolean,
  hosts: number,
) {
  const canDock = width >= MIN_SPLIT_WIDTH + RAIL_WIDTH && !compact;
  const rail = split && canDock && !railCollapsed;
  const picker = split && !canDock && choosing;
  const listVisible = !split || rail || picker;
  const showToggle =
    !compact &&
    hosts > 0 &&
    (split ? width >= MIN_SPLIT_WIDTH + HOST_WIDTH + (rail ? RAIL_WIDTH : 0) : width >= 840);
  return { canDock, rail, picker, listVisible, showToggle };
}

function statusText(agent: AggregatedAgent, label: string) {
  const pending = agent.pendingPermissionCount ?? 0;
  return pending > 0 ? label + " · " + pending : label;
}

const AgentCard = memo(function AgentCard({
  agent,
  bucket,
  rail,
  pinned,
  full,
  onPin,
  onOpen,
}: AgentRow & {
  rail: boolean;
  pinned: boolean;
  full: boolean;
  onOpen: (agent: AggregatedAgent) => void;
  onPin?: (agent: AggregatedAgent) => void;
}) {
  const { t } = useTranslation();
  const compact = useIsCompactFormFactor();
  const stacked = rail || compact;
  const time = useActivityTime(agent.lastActivityAt);
  const open = useCallback(() => onOpen(agent), [agent, onOpen]);
  const pin = useCallback(() => onPin?.(agent), [agent, onPin]);

  const name = agent.title?.trim() || t("schedules.untitledAgent");
  const disabled = full && !pinned;
  const pinLabel = pinned ? name : t("controlCenter.pin", { name });
  const status = agent.native
    ? t(agent.native.nativeArchived ? "sidebar.archived.title" : "importSession.history")
    : statusText(agent, getStatusBucketLabel(bucket, t));
  return (
    <View style={[styles.card, pinned && styles.chosen]}>
      <PressHighlight
        accessibilityRole="button"
        testID={`control-agent-${agent.serverId}-${agent.id}`}
        onPress={rail ? pin : open}
        disabled={rail && disabled}
        style={[styles.cardBody, rail && styles.condensed]}
        highlightStyle={styles.selected}
      >
        <View style={styles.copy}>
          <Text style={styles.title} numberOfLines={1}>
            {name}
          </Text>

          {stacked ? (
            <Text style={[styles.label, styles[bucket]]} numberOfLines={1}>
              {status} · {agent.serverLabel} · {time}
            </Text>
          ) : null}
        </View>
        {!stacked ? (
          <View style={styles.trailing}>
            <Text style={[styles.label, styles[bucket]]}>{status}</Text>
            <Text style={styles.muted} numberOfLines={1}>
              {agent.serverLabel} · {time}
            </Text>
          </View>
        ) : null}
      </PressHighlight>
      {onPin ? (
        <Button
          variant="ghost"
          leftIcon={pinned ? Check : SplitButtonIcon}
          disabled={disabled}
          style={styles.action}
          accessibilityLabel={disabled ? t("controlCenter.full") : pinLabel}
          testID={`control-pin-${agent.serverId}-${agent.id}`}
          aria-selected={pinned}
          onPress={pin}
        >
          {!stacked && !pinned && !full ? t("controlCenter.split") : null}
        </Button>
      ) : null}
    </View>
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

function StatusFilters({ compact, children }: { compact: boolean; children: ReactNode }) {
  if (!compact) return <View style={styles.filters}>{children}</View>;
  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {children}
    </ScrollView>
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
      <Text
        style={[styles.count, count === 0 && styles.muted, count > 0 && status && styles[status]]}
      >
        {count}
      </Text>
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
  historyPartial,
}: Pick<
  AggregatedAgentsResult,
  "agents" | "directories" | "isLoading" | "refreshAll" | "historyPartial"
>) {
  const { t } = useTranslation();
  const compact = useIsCompactFormFactor();
  const addHost = useAddHost();
  const [query, setQuery] = useState("");
  const [serverId, setServerId] = useState<string | null>(null);
  const [bucket, setBucket] = useState<StatusBucket | null>(null);
  const [width, setWidth] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [splitHosts, setSplitHosts] = useState(false);
  const model = useMemo(
    () => buildControlCenter(directories, agents, { query, serverId, bucket }),
    [directories, agents, query, serverId, bucket],
  );
  const { empty, selected, online, total, counts, rows } = model;
  const [selection, setSelection] = useState(emptySplit);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [ratioIndex, setRatioIndex] = useState(0);
  const ratio = COLUMN_RATIOS[ratioIndex];
  const viewport = useViewportSnapshot();
  const canSplit = canShowControlSplit(isNative, viewport.width, viewport.height);
  const count = canSplit ? selection.panes.length : 0;
  const [overview, setOverview] = useState(false);
  const toggleOverview = useCallback(() => {
    setOverview((value) => !value);
    setChoosing(false);
  }, []);
  const split = count > 0 && !overview;
  const { canDock, rail, picker, listVisible, showToggle } = panelLayout(
    width,
    compact,
    split,
    railCollapsed,
    choosing,
    directories.length,
  );
  const toggleList = useCallback(() => {
    if (canDock) setRailCollapsed((value) => !value);
    else setChoosing((value) => !value);
  }, [canDock]);
  const resize = useCallback(() => setRatioIndex((i) => (i + 1) % COLUMN_RATIOS.length), []);
  const activate = useCallback(
    (key: string) =>
      setSelection((current) => (current.active === key ? current : { ...current, active: key })),
    [],
  );
  const close = useCallback(
    (key: string) => setSelection((current) => closePane(current, key)),
    [],
  );
  const resolve = useResolveChat();
  const open = useCallback(
    (agent: AggregatedAgent) => {
      void resolve(agent, openAgent);
    },
    [resolve],
  );
  const pin = useCallback(
    (agent: AggregatedAgent) => {
      void resolve(agent, (chat) => {
        setSelection((current) => pinAgent(current, chat));
        setOverview(false);
        setChoosing(false);
      });
    },
    [resolve],
  );
  const renderAgent = useCallback(
    ({ item }: { item: AgentRow }) => (
      <AgentCard
        {...item}
        rail={rail}
        onPin={canSplit ? pin : undefined}
        onOpen={open}
        pinned={canSplit && selection.panes.some((pane) => pane.key === agentKey(item))}
        full={count === MAX_PANES}
      />
    ),
    [rail, pin, open, selection.panes, count, canSplit],
  );
  const side = showToggle && (split ? splitHosts : !collapsed);
  const history = useImportSession({ serverId: selected?.serverId, history: true });
  const toast = useOptionalToast();
  const sync = useCallback(() => {
    refreshAll();
    // Reading the shared timeline doesn't reload a provider process or interrupt an active turn.
    if (!canSplit) return;
    for (const { serverId: host, agentId } of selection.panes) {
      const session = useSessionStore.getState().sessions[host];
      if (
        !session ||
        !directories.some((h) => h.serverId === host && h.connectionStatus === "online")
      )
        continue;
      const cursor = session.agentTimelineCursor.get(agentId);
      void getHostRuntimeStore()
        .fetchAgentTimeline(host, agentId, planTimelineResumeFetch(cursor))
        .catch(() => toast?.error(t("controlCenter.syncError")));
    }
  }, [refreshAll, selection.panes, directories, toast, t, canSplit]);
  const showActionLabel = width >= 600 && !compact;
  const canCreate = selected ? selected.connectionStatus === "online" : online > 0;
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width),
    [],
  );
  const toggleHosts = useCallback(() => {
    if (split) setSplitHosts((value) => !value);
    else setCollapsed((value) => !value);
  }, [split]);
  const createWorkspace = useCallback(
    () => router.push(buildNewWorkspaceRoute({ serverId: selected?.serverId })),
    [selected?.serverId],
  );
  const openMatch = useCallback(() => {
    if (rows.length === 1) (split ? pin : open)(rows[0].agent);
  }, [rows, split, pin, open]);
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
        {count > 0 ? (
          <Button
            testID="control-overview"
            variant="ghost"
            onPress={toggleOverview}
            leftIcon={overview ? SplitButtonIcon : LayoutDashboard}
            accessibilityLabel={overview ? t("controlCenter.split") : t("controlCenter.title")}
          >
            {overview ? t("controlCenter.split") + " · " + count : null}
          </Button>
        ) : null}
        {split ? (
          <Button
            variant={listVisible ? "secondary" : "ghost"}
            leftIcon={ListFilter}
            onPress={toggleList}
            testID="control-choose"
            aria-expanded={listVisible}
            accessibilityLabel={t("controlCenter.choose")}
          >
            {showActionLabel ? t("controlCenter.choose") : null}
          </Button>
        ) : null}
        {split && count > 1 && width >= MIN_SPLIT_WIDTH ? (
          <Button
            variant="outline"
            testID="control-resize"
            accessibilityLabel={t("controlCenter.resize")}
            onPress={resize}
          >
            {Math.round(ratio * 100)} / {Math.round((1 - ratio) * 100)}
          </Button>
        ) : null}
        {directories.length > 0 ? (
          <Button
            variant="ghost"
            leftIcon={isAgentOS ? SyncIcon : RefreshCw}
            accessibilityLabel={t("controlCenter.refresh")}
            onPress={sync}
            loading={isLoading}
            disabled={!online}
          />
        ) : null}
        {showToggle ? (
          <Button
            variant="ghost"
            leftIcon={PanelRight}
            accessibilityLabel={t("sidebar.actions.hosts")}
            testID="control-toggle-hosts"
            aria-expanded={side}
            onPress={toggleHosts}
          />
        ) : null}
        {canCreate && !split && !agents.length ? (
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
      agents.length,
      split,
      overview,
      toggleOverview,
      listVisible,
      toggleList,
      count,
      width,
      resize,
      ratio,
      directories.length,
      t,
      sync,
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

  const importAction = useMemo(
    () =>
      canCreate ? (
        <Button
          variant="outline"
          leftIcon={isAgentOS ? HistoryIcon : Clock}
          onPress={history.open}
          accessibilityLabel={t("importSession.history")}
          testID="control-import"
          style={styles.importButton}
        >
          {compact ? null : t("importSession.history")}
        </Button>
      ) : null,
    [compact, canCreate, history.open, t],
  );
  const header = useMemo(
    () => (
      <View style={styles.stack}>
        {!side && (!rail || directories.length > 1) ? hostOptions : null}
        {historyPartial ? <Text style={styles.muted}>{t("controlCenter.partial")}</Text> : null}
        {rail ? importAction : null}
        {count === MAX_PANES ? <Text style={styles.muted}>{t("controlCenter.full")}</Text> : null}
        {directories.length > 0 ? (
          <>
            <View style={styles.row}>
              <View style={styles.list}>
                <SearchField
                  value={query}
                  onChangeText={setQuery}
                  placeholder={
                    rail ? t("importSession.searchPlaceholder") : t("controlCenter.search")
                  }
                  clearAccessibilityLabel={t("shell.commandCenter.clearSearch")}
                  clearOnEscape
                  fullWidth
                  variant="card"
                  onSubmitEditing={openMatch}
                />
              </View>
              {!rail ? importAction : null}
            </View>
            <StatusFilters compact={compact}>
              {[null, ...STATUS_BUCKET_ORDER]
                .filter(
                  (status) =>
                    (!rail && !compact) || !status || counts[status] > 0 || status === bucket,
                )
                .map((status) => (
                  <StatusOption
                    key={status ?? "all"}
                    status={status}
                    active={status === bucket}
                    count={status ? counts[status] : total}
                    onSelect={setBucket}
                  />
                ))}
            </StatusFilters>
          </>
        ) : null}
      </View>
    ),
    [
      compact,
      historyPartial,
      count,
      side,
      rail,
      importAction,
      hostOptions,
      directories.length,
      query,
      t,
      openMatch,
      bucket,
      counts,
      total,
    ],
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
  const title = showToggle ? `moodytiger · ${t("controlCenter.title")}` : t("controlCenter.title");
  return (
    <View style={styles.screen} onLayout={onLayout}>
      {history.sheet}
      <MenuHeader
        title={split ? t("controlCenter.split") + " · " + count + "/" + MAX_PANES : title}
        rightContent={actions}
      />
      <View style={styles.body}>
        {listVisible ? (
          <AgentTaskList
            style={rail ? styles.rail : styles.list}
            contentStyle={[styles.content, rail && styles.railContent]}
            rows={rows}
            filtered={!!query.trim() || bucket !== null}
            header={header}
            renderTask={renderAgent}
            empty={emptyView}
          />
        ) : null}
        {count > 0 ? (
          <ControlCenterPanes
            selection={selection}
            agents={agents}
            directories={directories}
            hidden={overview || picker}
            ratio={ratio}
            onActivate={activate}
            onClose={close}
          />
        ) : null}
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
    width: HOST_WIDTH,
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
  filters: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[1], alignItems: "center" },
  importButton: { alignSelf: "flex-start", minHeight: TOUCH_TARGET },
  chosen: {
    backgroundColor: theme.colorScheme === "light" ? "#EAE1D2" : theme.colors.surfaceSelected,
  },
  metric: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: theme.borderRadius.lg,
    minWidth: 0,
    minHeight: TOUCH_TARGET,
    paddingVertical: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
    borderBottomWidth: 2,
    borderColor: "transparent",
    gap: theme.spacing[2],
  },
  activeMetric: { borderColor: "#F37434" },
  selected: { backgroundColor: theme.colors.surfaceSelected },
  count: {
    fontSize: theme.fontSize.content,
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
  action: { minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET },
  rail: {
    backgroundColor: theme.colorScheme === "light" ? "#F8F4EE" : theme.colors.surface1,
    flexGrow: 0,
    flexShrink: 0,
    width: RAIL_WIDTH,
    borderEndWidth: 1,
    borderColor: theme.colors.border,
  },
  railContent: { padding: theme.spacing[2] },
  condensed: { padding: theme.spacing[2], gap: theme.spacing[2] },
  card: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: theme.borderRadius.md,
    overflow: "hidden",
    backgroundColor: theme.colorScheme === "light" ? "#FAFBF9" : theme.colors.surface1,
    borderColor: theme.colorScheme === "light" ? "#EAE1D2" : theme.colors.border,
    borderBottomWidth: 1,
    paddingEnd: theme.spacing[1],
  },
  cardBody: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    padding: theme.spacing[3],
    gap: theme.spacing[3],
  },
  copy: { flex: 1, minWidth: 0, gap: theme.spacing[1] },
  trailing: { maxWidth: "40%", alignItems: "flex-end", gap: theme.spacing[2] },
  empty: { padding: theme.spacing[6], gap: theme.spacing[3], alignItems: "center" },
}));
