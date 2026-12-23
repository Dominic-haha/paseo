import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { MobileIcon } from "@/brand/icons";
import { ScreenTitle } from "@/components/headers/screen-title";
import { useWorkspaceRef } from "@/workspace/context";
import { WorkspaceTabIcon, WorkspaceTabPresentationResolver } from "../workspace-tab-presentation";
import type { WorkspaceTabDescriptor } from "../workspace-tabs-types";
import { toSingleLineTitle } from "../tabs/agent-tab-tooltip";

export function ConversationTitle({ tab }: { tab: WorkspaceTabDescriptor | null }) {
  const workspace = useWorkspaceRef();
  const { t } = useTranslation();
  const newChat = t("controlCenter.newConversation");
  if (!tab || tab.kind === "new_tab" || tab.kind === "draft") {
    return (
      <View style={styles.row}>
        <MobileIcon name="talk" size={19} />
        <ScreenTitle testID="workspace-header-title" style={styles.title}>
          {newChat}
        </ScreenTitle>
      </View>
    );
  }
  return (
    <WorkspaceTabPresentationResolver tab={tab} workspace={workspace}>
      {(presentation) => (
        <View style={styles.row}>
          <WorkspaceTabIcon presentation={presentation} active size={20} backdrop="surface0" />
          <ScreenTitle testID="workspace-header-title" style={styles.title}>
            {toSingleLineTitle(presentation.label) ||
              (tab.kind === "agent" ? newChat : t("common.states.loading"))}
          </ScreenTitle>
        </View>
      )}
    </WorkspaceTabPresentationResolver>
  );
}

const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    minWidth: 0,
    flexShrink: 1,
    gap: theme.spacing[2],
  },
  title: { fontWeight: theme.fontWeight.semibold, fontSize: theme.fontSize.lg },
}));
