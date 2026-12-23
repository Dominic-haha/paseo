import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { MobileIcon } from "@/brand/icons";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useIconButtonChromeStyle } from "@/components/ui/icon-button-chrome";
import { useWorkspaceRef, useWorkspaceScreenModel } from "@/workspace/context";
import type { WorkspaceCompactHeaderTabs } from "../adaptive-workspace-chrome";
import { WorkspaceNewTabMenuContent } from "../workspace-new-tab-menu";

export function SingleTabNewButton({ singleTab }: { singleTab: WorkspaceCompactHeaderTabs }) {
  const { t } = useTranslation();
  const workspace = useWorkspaceRef();
  const style = useIconButtonChromeStyle({ size: "large" });
  const panePanelKinds = useMemo(() => singleTab.tabs.map((tab) => tab.kind), [singleTab.tabs]);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        testID="workspace-new-tab-button"
        accessibilityRole="button"
        accessibilityLabel={t("workspace.tabs.actions.newTab")}
        style={style}
      >
        <MobileIcon name="add" />
      </DropdownMenuTrigger>
      <WorkspaceNewTabMenuContent
        workspace={workspace}
        purpose="primary"
        host="main"
        panePanelKinds={panePanelKinds}
        paneId={singleTab.actions.pane?.id}
      />
    </DropdownMenu>
  );
}

export function useSingleTabActions(singleTab?: WorkspaceCompactHeaderTabs) {
  const { t } = useTranslation();
  const { commands, dialogs } = useWorkspaceScreenModel();
  const tab = singleTab?.tabs[0];
  const pane = singleTab?.actions.pane;
  const close = useCallback(() => {
    if (tab) void commands.tabs.close(tab.tabId);
  }, [commands, tab]);
  const rename = useCallback(() => {
    if (tab) dialogs.openRenameTab(tab);
  }, [dialogs, tab]);
  return useMemo(
    () =>
      tab ? (
        <>
          {tab.kind === "agent" ? (
            <DropdownMenuItem onSelect={rename}>{t("workspace.tabs.menu.rename")}</DropdownMenuItem>
          ) : null}
          {pane?.splitRight ? (
            <DropdownMenuItem onSelect={pane.splitRight}>
              {t("workspace.tabs.actions.splitRight")}
            </DropdownMenuItem>
          ) : null}
          {pane?.splitDown ? (
            <DropdownMenuItem onSelect={pane.splitDown}>
              {t("workspace.tabs.actions.splitDown")}
            </DropdownMenuItem>
          ) : null}
          {pane?.toggleMaximized ? (
            <DropdownMenuItem onSelect={pane.toggleMaximized}>
              {t(
                pane.maximized
                  ? "workspace.tabs.actions.restorePane"
                  : "workspace.tabs.actions.maximizePane",
              )}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={close}>{t("workspace.tabs.menu.close")}</DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      ) : undefined,
    [tab, pane, close, rename, t],
  );
}
