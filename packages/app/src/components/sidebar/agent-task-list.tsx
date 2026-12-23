import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { memo, useCallback, useMemo, type ReactElement } from "react";
import { FlatList, Text, View, type StyleProp, type ViewStyle } from "react-native";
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
  const icon = useProviderIcon(group.provider, group.serverId);
  const toggle = useSidebarCollapsedSectionsStore((state) => state.toggleWorkspaceGroupCollapsed);
  const onPress = useCallback(() => toggle(group.key), [group.key, toggle]);
  return (
    <PressHighlight
      accessibilityRole="button"
      aria-expanded={!group.collapsed}
      testID={`task-group-${group.provider}`}
      disabled={filtered}
      onPress={onPress}
      style={styles.heading}
      highlightStyle={styles.highlight}
    >
      <DensityIcon icon={icon} size="md" color="foreground" />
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
  const collapsed = useSidebarCollapsedSectionsStore((state) => state.collapsedWorkspaceGroupKeys);
  const items = useMemo(
    () => groupAgentTasks(rows, collapsed, filtered),
    [rows, collapsed, filtered],
  );
  const renderItem = useCallback(
    ({ item }: { item: TaskItem }) =>
      item.kind === "group" ? (
        <TaskHeader group={item} filtered={filtered} />
      ) : (
        renderTask({ item: item.row })
      ),
    [renderTask, filtered],
  );
  return (
    <FlatList
      style={style}
      contentContainerStyle={contentStyle}
      data={items}
      keyExtractor={taskKey}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      renderItem={renderItem}
    />
  );
}

function taskKey(item: TaskItem) {
  return item.key;
}

const styles = StyleSheet.create((theme) => ({
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[2],
    minHeight: TOUCH_TARGET,
    borderRadius: theme.borderRadius.md,
  },
  highlight: { backgroundColor: theme.colors.surfaceSelected },
  name: {
    flex: 1,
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
  pending: { width: 7, height: 7, borderRadius: 4, backgroundColor: theme.colors.statusWarning },
}));
