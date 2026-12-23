import { NewIcon } from "@/brand/icons";
import { ink, isAgentOS } from "@/brand/mobile";
import Plus from "lucide-react-native/icons/plus";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useNewChat } from "@/hooks/use-chat-actions";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { memo, useState, useCallback, useMemo, type ReactElement } from "react";
import { FlatList, Platform, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useProviderIcon } from "@/components/provider-icons";
import { DensityIcon } from "@/components/ui/density-icon";
import { PressHighlight } from "@/components/ui/press-highlight";
import { TOUCH_TARGET } from "@/components/ui/control-geometry";
import { useSidebarCollapsedSectionsStore } from "@/stores/sidebar-collapsed-sections-store";
import { groupAgentTasks, type AgentTask, type TaskGroup, type TaskItem } from "./agent-task-model";

const TaskHeader = memo(function TaskHeader({
  group,
  filtered,
}: {
  group: TaskGroup;
  filtered: boolean;
}) {
  const { t } = useTranslation();
  const chat = useNewChat(group.serverId, group.provider);
  const icon = useProviderIcon(group.provider, group.serverId);
  const toggle = useSidebarCollapsedSectionsStore((state) => state.toggleWorkspaceGroupCollapsed);
  const onPress = useCallback(() => toggle(group.key), [group.key, toggle]);
  return (
    <View style={styles.headerRow}>
      <PressHighlight
        accessibilityRole="button"
        aria-expanded={!group.collapsed}
        testID={`task-group-${group.provider}`}
        disabled={filtered}
        onPress={onPress}
        style={styles.heading}
        highlightStyle={styles.highlight}
      >
        {!isAgentOS ? <DensityIcon icon={icon} size="md" color="foreground" /> : null}
        <Text style={styles.name} numberOfLines={1}>
          {group.label}
        </Text>
        {group.needsInput ? <View style={styles.pending} /> : null}
        <Text style={styles.count}>{group.count}</Text>
        {!filtered ? (
          <DensityIcon
            icon={group.collapsed ? ChevronRight : ChevronDown}
            size="sm"
            color="foregroundMuted"
          />
        ) : null}
      </PressHighlight>
      <Button
        variant="ghost"
        leftIcon={isAgentOS ? NewIcon : Plus}
        accessibilityLabel={t("controlCenter.newChat", { provider: group.label })}
        testID={`new-chat-${group.provider}`}
        loading={chat.busy}
        onPress={chat.onPress}
      />
    </View>
  );
});

export function AgentTaskList({
  rows,
  filtered,
  renderTask,
  header,
  empty,
  style,
  contentStyle,
}: {
  rows: readonly AgentTask[];
  filtered: boolean;
  renderTask: (info: { item: AgentTask }) => ReactElement;
  header: ReactElement;
  empty: ReactElement | null;
  style: StyleProp<ViewStyle>;
  contentStyle: StyleProp<ViewStyle>;
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const collapsed = useSidebarCollapsedSectionsStore((state) => state.collapsedWorkspaceGroupKeys);
  const items = useMemo(
    () => groupAgentTasks(rows, collapsed, filtered, expanded),
    [rows, collapsed, filtered, expanded],
  );
  const renderItem = useCallback(
    ({ item }: { item: TaskItem }) => {
      if (item.kind === "group") return <TaskHeader group={item} filtered={filtered} />;
      if (item.kind === "task") return renderTask({ item: item.row });
      return <ShowChats item={item} setExpanded={setExpanded} />;
    },
    [renderTask, filtered],
  );
  return (
    <FlatList
      style={style}
      contentContainerStyle={contentStyle}
      data={items}
      keyExtractor={taskKey}
      keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      renderItem={renderItem}
    />
  );
}

function ShowChats({
  item,
  setExpanded,
}: {
  item: Extract<TaskItem, { kind: "more" }>;
  setExpanded: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
}) {
  const { t } = useTranslation();
  const toggle = useCallback(
    () =>
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(item.provider)) next.delete(item.provider);
        else next.add(item.provider);
        return next;
      }),
    [item.provider, setExpanded],
  );
  return (
    <Button variant="ghost" testID={`show-chats-${item.provider}`} onPress={toggle}>
      {item.expanded
        ? t("controlCenter.lessChats")
        : t("controlCenter.showChats", { count: item.count })}
    </Button>
  );
}
function taskKey(item: TaskItem) {
  return item.key;
}

const styles = StyleSheet.create((theme) => ({
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: isAgentOS ? theme.spacing[2] : 0,
    paddingHorizontal: isAgentOS ? theme.spacing[2] : 0,
  },
  heading: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[2],
    minHeight: TOUCH_TARGET,
    borderRadius: theme.borderRadius.md,
  },
  highlight: { backgroundColor: theme.colors.surfaceSelected },
  name: {
    flexShrink: 1,
    flexGrow: isAgentOS ? 0 : 1,
    fontSize: theme.fontSize.content,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foreground,
  },
  count: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foregroundMuted,
    fontVariant: ["tabular-nums"],
  },
  pending: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: isAgentOS ? ink.tangerine : theme.colors.statusWarning,
  },
}));
