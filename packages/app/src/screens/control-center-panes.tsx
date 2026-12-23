import { ExpandIcon, CloseIcon, SplitIcon } from "@/brand/icons";
import { isAgentOS, ink } from "@/brand/mobile";
import { providerTitle } from "@/components/sidebar/agent-task-model";
import { KeyboardReservedContent } from "@/keyboard/shift";
import { isNative } from "@/constants/platform";
import { useProviderIcon } from "@/components/provider-icons";
import { DensityIcon } from "@/components/ui/density-icon";
import Maximize2 from "lucide-react-native/icons/maximize-2";
import Minimize2 from "lucide-react-native/icons/minimize-2";
import X from "lucide-react-native/icons/x";
import { Fragment, useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View, type LayoutChangeEvent } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { EmbeddedComposer } from "@/agent-embed";
import { useClaimFocusProps } from "@/agent-embed/claim-focus";
import { RetainedPanel } from "@/components/retained-panel";
import { Button } from "@/components/ui/button";
import { TOUCH_TARGET } from "@/components/ui/control-geometry";
import { PressHighlight } from "@/components/ui/press-highlight";
import { FilePanelLoading } from "@/file-panels/loading";
import { getStatusBucketLabel } from "@/hooks/sidebar-status-view-model";
import type { AggregatedAgent, HostDirectory } from "@/hooks/use-aggregated-agents";
import { createLazyPanel } from "@/panels/lazy-panel";
import { deriveSidebarStateBucket } from "@/utils/sidebar-agent-state";
import {
  directoryState,
  type PinnedAgent,
  type SplitSelection,
  splitRects,
} from "./control-center-model";

const FocusIcon = isAgentOS ? ExpandIcon : Maximize2;
const RestoreIcon = isAgentOS ? SplitIcon : Minimize2;
const GridViewport = isNative ? KeyboardReservedContent : Fragment;
const AgentEmbed = createLazyPanel(
  async () => (await import("@/agent-embed")).AgentEmbed,
  <FilePanelLoading />,
);
const composer: EmbeddedComposer = { inputMode: "message", placeholder: undefined };

interface PaneActions {
  onActivate: (key: string) => void;
  onClose: (key: string) => void;
}

interface PanesProps extends PaneActions {
  selection: SplitSelection;
  directories: HostDirectory[];
  agents: AggregatedAgent[];
  ratio: number;
  hidden: boolean;
}

export function ControlCenterPanes({
  selection,
  directories,
  agents,
  ratio,
  hidden,
  onActivate,
  onClose,
}: PanesProps) {
  const { t } = useTranslation();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const measure = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width && height) setSize({ width, height });
  }, []);
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => setExpanded((value) => !value), []);
  const { panes, active } = selection;
  const grid = splitRects(size.width, size.height, panes.length, ratio);
  const tabs = panes.length > 1 && (!grid || expanded);
  const sessions = panes.map((pane) => {
    const host = directories.find((h) => h.serverId === pane.serverId);
    const agent = agents.find((a) => a.serverId === pane.serverId && a.id === pane.agentId);
    const name = agent?.title?.trim() || pane.title || t("schedules.untitledAgent");
    return { pane, host, agent, name };
  });
  return (
    <RetainedPanel active={!hidden} style={styles.container} testID="control-split">
      <GridViewport>
        <View style={styles.container} onLayout={measure}>
          {tabs ? (
            <View style={styles.tabs} testID="control-tabs">
              {sessions.map(({ pane, name }, index) => (
                <PaneTab
                  key={pane.key}
                  pane={pane}
                  label={name}
                  index={index}
                  selected={active === pane.key}
                  onActivate={onActivate}
                />
              ))}
            </View>
          ) : null}
          <View style={styles.container}>
            {sessions.map(({ pane, agent, host, name }, index) => {
              const selected = active === pane.key;
              return (
                <RetainedPanel
                  key={pane.key}
                  active={!tabs || selected}
                  style={[
                    styles.frame,
                    !tabs && grid ? grid[index] : styles.fill,
                    selected && panes.length > 1 && styles.selected,
                  ]}
                  testID={`control-pane-${pane.serverId}-${pane.agentId}`}
                >
                  <Conversation
                    pane={pane}
                    name={name}
                    host={host}
                    agent={agent}
                    onActivate={onActivate}
                    onClose={onClose}
                    expanded={expanded}
                    onExpand={grid ? toggle : undefined}
                  />
                </RetainedPanel>
              );
            })}
          </View>
        </View>
      </GridViewport>
    </RetainedPanel>
  );
}

function PaneTab({
  pane,
  label,
  index,
  selected,
  onActivate,
}: {
  pane: PinnedAgent;
  label: string;
  index: number;
  selected: boolean;
  onActivate: PaneActions["onActivate"];
}) {
  const activate = useCallback(() => onActivate(pane.key), [onActivate, pane.key]);
  return (
    <PressHighlight
      accessibilityRole="tab"
      aria-selected={selected}
      testID={`control-tab-${index}`}
      style={[styles.tab, selected && styles.activeTab]}
      highlightStyle={styles.activeTab}
      onPress={activate}
    >
      <Text style={styles.title} numberOfLines={1}>
        {index + 1} · {label}
      </Text>
    </PressHighlight>
  );
}

function Conversation({
  pane,
  name,
  host,
  agent,
  onActivate,
  onClose,
  expanded,
  onExpand,
}: PaneActions & {
  pane: PinnedAgent;
  name: string;
  host: HostDirectory | undefined;
  agent: AggregatedAgent | undefined;
  expanded: boolean;
  onExpand: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const activate = useCallback(() => onActivate(pane.key), [onActivate, pane.key]);
  const claim = useClaimFocusProps(activate);
  const expand = useCallback(() => {
    activate();
    onExpand?.();
  }, [activate, onExpand]);
  const close = useCallback(() => onClose(pane.key), [onClose, pane.key]);
  const icon = useProviderIcon(agent?.provider ?? "", pane.serverId);
  const state = host && directoryState(host);
  const live =
    host?.connectionStatus === "online" &&
    (host.agentDirectoryStatus === "ready" || host.agentDirectoryStatus === "revalidating") &&
    agent;
  function getStatus() {
    if (live) return getStatusBucketLabel(deriveSidebarStateBucket(live), t);
    if (!state || state === "online") return t("controlCenter.missing");
    if (state === "syncing" || state === "syncError") return t(`controlCenter.${state}`);
    return t(`common.connectionStatus.${state}`);
  }
  const status = getStatus();
  return (
    <View {...claim} style={styles.container}>
      <View style={styles.heading}>
        {agent ? <DensityIcon icon={icon} size="md" color="foreground" /> : null}
        <PressHighlight
          style={styles.info}
          onPress={activate}
          accessibilityRole="button"
          highlightStyle={styles.activeTab}
        >
          <Text numberOfLines={1} style={styles.title}>
            {name}
          </Text>
          <Text numberOfLines={1} style={styles.muted}>
            {agent ? providerTitle(agent.provider) : ""} · {status} · {host?.label ?? pane.host}
          </Text>
        </PressHighlight>
        {onExpand ? (
          <Button
            variant="ghost"
            leftIcon={expanded ? RestoreIcon : FocusIcon}
            style={styles.action}
            accessibilityLabel={expanded ? t("controlCenter.restore") : t("controlCenter.expand")}
            onPress={expand}
            testID={`control-expand-${pane.serverId}-${pane.agentId}`}
          />
        ) : null}
        <Button
          variant="ghost"
          leftIcon={isAgentOS ? CloseIcon : X}
          style={styles.action}
          accessibilityLabel={t("controlCenter.unpin", { name })}
          onPress={close}
          testID={`control-close-${pane.serverId}-${pane.agentId}`}
        />
      </View>
      {host ? (
        <RetainedPanel active={Boolean(live)}>
          <AgentEmbed serverId={pane.serverId} agentId={pane.agentId} composer={composer} />
        </RetainedPanel>
      ) : null}
      {!live ? (
        <View style={styles.center}>
          <Text style={styles.muted}>{status}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: { flex: 1, minWidth: 0, minHeight: 0, overflow: "hidden" },
  frame: {
    borderRadius: isAgentOS ? 16 : 0,
    position: "absolute",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface0,
  },
  fill: { top: 0, bottom: 0, left: 0, right: 0 },
  selected: { borderColor: isAgentOS ? ink.tangerine : theme.colors.accent },
  tabs: { flexDirection: "row", backgroundColor: theme.colors.surface1 },
  tab: {
    flex: 1,
    minWidth: 0,
    minHeight: TOUCH_TARGET,
    justifyContent: "center",
    paddingHorizontal: theme.spacing[2],
  },
  activeTab: { backgroundColor: theme.colors.surfaceSelected },
  heading: {
    paddingStart: theme.spacing[3],
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.colors.surface1,
    borderBottomWidth: 1,
    borderColor: theme.colors.border,
  },
  info: {
    flex: 1,
    minWidth: 0,
    minHeight: TOUCH_TARGET,
    justifyContent: "center",
    paddingHorizontal: theme.spacing[3],
    paddingVertical: isAgentOS ? theme.spacing[2] : theme.spacing[1],
  },
  title: {
    fontSize: isAgentOS ? theme.fontSize.content : theme.fontSize.sm,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foreground,
  },
  muted: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  action: { minWidth: TOUCH_TARGET, minHeight: TOUCH_TARGET },
}));
