import { useResolveChat } from "@/hooks/use-chat-actions";
import Clock from "lucide-react-native/icons/clock";
import { memo, useCallback, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { PressHighlight } from "@/components/ui/press-highlight";
import { SearchField } from "@/components/ui/search-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { getStatusBucketLabel } from "@/hooks/sidebar-status-view-model";
import { useActivityTime } from "@/hooks/use-activity-time";
import { useAggregatedAgents } from "@/hooks/use-aggregated-agents";
import { useAddHost } from "@/hosts/add-host";
import { buildControlCenter } from "@/screens/control-center-model";
import { useActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import { useSessionStore } from "@/stores/session-store";
import { useSidebarViewStore, type SidebarTaskView } from "@/stores/sidebar-view-store";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { AgentTaskList } from "./agent-task-list";
import { useIsCompactFormFactor } from "@/constants/layout";
import { providerTitle, type AgentTask } from "./agent-task-model";
import { useSidebarListBottomInsets } from "./sidebar-list-scroll";
import { SidebarToastStage } from "./sidebar-toast-region";

export function TaskViewSwitch() {
  const { t } = useTranslation();
  const value = useSidebarViewStore((state) => state.taskView);
  const change = useSidebarViewStore((state) => state.setTaskView);
  return (
    <View style={styles.switcher}>
      <SegmentedControl<SidebarTaskView>
        fill
        touchLine
        value={value}
        onValueChange={change}
        options={[
          {
            value: "agents",
            label: t("settings.hostSections.agents"),
            testID: "sidebar-view-agents",
          },
          {
            value: "workspaces",
            label: t("settings.hostSections.workspaces"),
            testID: "sidebar-view-workspaces",
          },
        ]}
      />
      {value === "workspaces" ? (
        <Text style={styles.hint}>{t("controlCenter.workspaceHint")}</Text>
      ) : null}
    </View>
  );
}

function ProviderShortcut({
  provider,
  active,
  onSelect,
}: {
  provider: string | null;
  active: boolean;
  onSelect: (id: string | null) => void;
}) {
  const { t } = useTranslation();
  const press = useCallback(() => onSelect(provider), [provider, onSelect]);
  return (
    <PressHighlight
      accessibilityRole="button"
      aria-selected={active}
      testID={"mobile-provider-" + (provider ?? "all")}
      onPress={press}
      style={styles.shortcut}
      highlightStyle={styles.selected}
    >
      <Text style={[styles.shortcutText, active && styles.current]} numberOfLines={1}>
        {provider ? providerTitle(provider) : t("controlCenter.allAgents")}
      </Text>
      {active ? <View style={styles.indicator} /> : null}
    </PressHighlight>
  );
}

function useMobileProviderFilter(rows: AgentTask[]) {
  const compact = useIsCompactFormFactor();
  const [choice, choose] = useState<string | null>(null);
  const providers = useMemo(
    () => Array.from(new Set(rows.map((row) => row.agent.provider))).sort(),
    [rows],
  );
  const current = compact && choice && providers.includes(choice) ? choice : null;
  const visible = useMemo(
    () => (current ? rows.filter((row) => row.agent.provider === current) : rows),
    [current, rows],
  );
  const shortcuts = useMemo(
    () =>
      compact && providers.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.shortcuts}
        >
          {[null, ...providers].map((provider) => (
            <ProviderShortcut
              key={provider ?? "all"}
              provider={provider}
              active={current === provider}
              onSelect={choose}
            />
          ))}
        </ScrollView>
      ) : null,
    [compact, current, providers],
  );
  return { visible, shortcuts, choose, current };
}

const Task = memo(function Task({
  item,
  selected,
  closeSidebar,
}: {
  item: AgentTask;
  selected: boolean;
  closeSidebar: () => void;
}) {
  const { agent, bucket } = item;
  const { t } = useTranslation();
  const compact = useIsCompactFormFactor();
  const time = useActivityTime(agent.lastActivityAt);
  const name = agent.title?.trim() || t("schedules.untitledAgent");
  const resolve = useResolveChat();
  const open = useCallback(() => {
    void resolve(agent, (chat) => {
      closeSidebar();
      navigateToAgent({
        serverId: chat.serverId,
        agentId: chat.id,
        workspaceId: chat.workspaceId,
        asTab: true,
      });
    });
  }, [agent, closeSidebar, resolve]);
  return (
    <PressHighlight
      accessibilityRole="button"
      aria-selected={selected}
      testID={`sidebar-task-${agent.serverId}-${agent.id}`}
      onPress={open}
      style={[styles.task, selected && styles.selected]}
      highlightStyle={styles.selected}
    >
      <Text style={styles.title} numberOfLines={compact ? 1 : 2}>
        {name}
      </Text>

      <View style={styles.row}>
        <Text style={[styles.hint, styles[bucket]]} numberOfLines={1}>
          {agent.native
            ? t(agent.native.nativeArchived ? "sidebar.archived.title" : "importSession.history")
            : getStatusBucketLabel(bucket, t)}{" "}
          · {agent.serverLabel}
        </Text>
        <Text style={styles.hint} numberOfLines={1}>
          {time}
        </Text>
      </View>
    </PressHighlight>
  );
});

export function SidebarAgentTasks({
  active,
  leading,
  closeSidebar,
  onHistory,
}: {
  active: boolean;
  leading: ReactNode;
  closeSidebar: () => void;
  onHistory: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const { directories, agents, refreshAll, isLoading, historyPartial } = useAggregatedAgents({
    demand: active,
    includeNative: true,
  });
  const { rows, empty } = useMemo(
    () => buildControlCenter(directories, agents, { query, bucket: null, serverId: null }),
    [directories, agents, query],
  );
  const { visible, shortcuts, choose, current } = useMobileProviderFilter(rows);
  const search = useCallback(
    (value: string) => {
      choose(null);
      setQuery(value);
    },
    [choose],
  );
  const addHost = useAddHost();
  const insets = useSidebarListBottomInsets();
  const selection = useActiveWorkspaceSelection();
  const serverId = selection?.serverId;
  const focused = useSessionStore((state) =>
    serverId ? state.sessions[serverId]?.focusedAgentId : null,
  );
  const renderTask = useCallback(
    ({ item }: { item: AgentTask }) => (
      <Task
        item={item}
        selected={item.agent.serverId === serverId && item.agent.id === focused}
        closeSidebar={closeSidebar}
      />
    ),
    [serverId, focused, closeSidebar],
  );
  const header = useMemo(
    () => (
      <>
        {leading}
        {historyPartial ? <Text style={styles.hint}>{t("controlCenter.partial")}</Text> : null}
        {directories.length > 0 ? (
          <View style={styles.search}>
            <View style={styles.field}>
              <SearchField
                value={query}
                onChangeText={search}
                placeholder={t("importSession.searchPlaceholder")}
                clearAccessibilityLabel={t("shell.commandCenter.clearSearch")}
                clearOnEscape
                fullWidth
                variant="card"
              />
            </View>
            <Button
              variant="ghost"
              leftIcon={Clock}
              accessibilityLabel={t("importSession.history")}
              onPress={onHistory}
              testID="sidebar-agent-history"
            />
          </View>
        ) : null}
        {shortcuts}
      </>
    ),
    [shortcuts, search, leading, directories.length, query, t, onHistory, historyPartial],
  );
  const message = useMemo(
    () =>
      empty ? (
        <View style={styles.message}>
          <Text style={styles.hint}>
            {empty === "noMatches"
              ? t("shell.commandCenter.noMatches")
              : t(`controlCenter.${empty}`)}
          </Text>
          {empty === "noHosts" ? <Button onPress={addHost}>{t("settings.addHost")}</Button> : null}
          {empty === "noAgents" || empty === "noMatches" ? (
            <Button variant="outline" onPress={onHistory}>
              {t("importSession.history")}
            </Button>
          ) : null}
          {empty === "offline" || empty === "syncError" ? (
            <Button onPress={refreshAll} loading={isLoading}>
              {t("schedules.retry")}
            </Button>
          ) : null}
        </View>
      ) : null,
    [empty, t, addHost, onHistory, refreshAll, isLoading],
  );
  const contentStyle = useMemo(() => ({ paddingBottom: insets.list }), [insets.list]);
  return (
    <View style={styles.body}>
      <AgentTaskList
        style={styles.body}
        contentStyle={contentStyle}
        rows={visible}
        filtered={!!query.trim() || !!current}
        header={header}
        empty={message}
        renderTask={renderTask}
      />
      <View pointerEvents="box-none" style={[styles.toasts, { bottom: insets.toasts }]}>
        <SidebarToastStage />
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  body: { flex: 1, minHeight: 0 },
  shortcuts: { paddingHorizontal: theme.spacing[2], gap: theme.spacing[1] },
  shortcut: {
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.borderRadius.md,
  },
  shortcutText: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.base },
  current: { color: theme.colors.foreground, fontWeight: theme.fontWeight.semibold },
  indicator: {
    height: 2,
    position: "absolute",
    bottom: 3,
    start: theme.spacing[2],
    end: theme.spacing[2],
    backgroundColor: theme.colors.foreground,
  },
  switcher: {
    paddingHorizontal: theme.spacing[3],
    gap: theme.spacing[2],
    paddingBottom: theme.spacing[2],
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    paddingStart: theme.spacing[3],
    paddingEnd: theme.spacing[1],
  },
  field: { flex: 1, minWidth: 0 },
  task: {
    gap: theme.spacing[1],
    marginHorizontal: theme.spacing[2],
    padding: theme.spacing[3],
    borderRadius: theme.borderRadius.md,
  },
  selected: { backgroundColor: theme.colors.surfaceSelected },
  title: {
    fontSize: theme.fontSize.content,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foreground,
  },
  row: { flexDirection: "row", justifyContent: "space-between", gap: theme.spacing[1] },
  hint: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted, flexShrink: 1 },
  running: { color: theme.colors.statusSuccess },
  failed: { color: theme.colors.statusDanger },
  done: { color: theme.colors.foregroundMuted },
  needs_input: { color: theme.colors.statusWarning },
  attention: { color: theme.colors.statusWarning },
  waiting: { color: theme.colors.statusWarning },
  message: { alignItems: "center", padding: theme.spacing[4], gap: theme.spacing[3] },
  toasts: { position: "absolute", top: 0, left: 0, right: 0 },
}));
