import type { WorkspaceTabDescriptor } from "../workspace-tabs-types";

// A shared header cannot replace each split pane's own controls.
export function hideConversationRail(
  tabs: readonly WorkspaceTabDescriptor[],
  ownsHeader: boolean,
  agentOS: boolean,
) {
  if (!agentOS || !ownsHeader || tabs.length !== 1) return false;
  const kind = tabs[0]?.kind;
  return kind === "agent" || kind === "draft" || kind === "new_tab";
}
