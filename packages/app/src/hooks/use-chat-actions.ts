import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOptionalToast } from "@/contexts/toast-context";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { generateDraftId } from "@/stores/draft-keys";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import {
  useSessionStore,
  normalizeWorkspaceDescriptor,
  type WorkspaceDescriptor,
} from "@/stores/session-store";
import { confirmDialog } from "@/utils/confirm-dialog";
import type { AggregatedAgent } from "./use-aggregated-agents";
import { forgetNativeEntry } from "./use-native-chats";

function currentClient(serverId: string) {
  const client = getHostRuntimeStore().getSnapshot(serverId)?.client;
  if (!client) throw new Error("Host disconnected");
  return client;
}
function isDefault(workspace: WorkspaceDescriptor) {
  return (
    workspace.metadata?.moodytigerDefault === true &&
    !workspace.projectId &&
    !workspace.background &&
    !workspace.archivingAt
  );
}

const pending = new Map<string, Promise<WorkspaceDescriptor>>();
async function findDefault(serverId: string) {
  const client = currentClient(serverId);
  const local = useSessionStore.getState().sessions[serverId]?.workspaces;
  for (const workspace of local?.values() ?? []) if (isDefault(workspace)) return workspace;
  // First launch can race the workspace directory subscription on another device.
  let cursor: string | undefined;
  do {
    const result = await client.fetchWorkspaces({ page: { limit: 200, cursor } });
    const existing = result.entries
      .map((entry) => normalizeWorkspaceDescriptor(entry))
      .find(isDefault);
    if (existing) return existing;
    cursor = result.pageInfo.nextCursor ?? undefined;
  } while (cursor);
  const payload = await client.createWorkspace({
    source: { kind: "managed_directory" },
    idempotencyKey: "moodytiger-default-" + serverId,
    metadata: { moodytigerDefault: true },
  });
  if (payload.error || !payload.workspace) throw new Error("Unable to create chat workspace");
  return normalizeWorkspaceDescriptor(payload.workspace);
}

export async function startChat(serverId: string, provider: string) {
  let request = pending.get(serverId);
  if (!request) {
    request = findDefault(serverId).finally(() => pending.delete(serverId));
    pending.set(serverId, request);
  }
  const workspace = await request;
  useSessionStore.getState().mergeWorkspaces(serverId, [workspace]);
  navigateToWorkspace({
    serverId,
    workspaceId: workspace.id,
    asTab: true,
    target: {
      kind: "draft",
      draftId: generateDraftId(),
      setup: {
        provider,
        cwd: workspace.workspaceDirectory,
        modeId: null,
        model: null,
        thinkingOptionId: null,
        providerOptions: {},
      },
    },
  });
}

export function useNewChat(serverId: string, provider: string) {
  const toast = useOptionalToast();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const onPress = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await startChat(serverId, provider);
    } catch {
      toast?.error(t("controlCenter.newChatFailed"));
    } finally {
      setBusy(false);
    }
  }, [busy, provider, serverId, t, toast]);
  return { busy, onPress };
}

const opening = new Set<string>();
export function useResolveChat() {
  const toast = useOptionalToast();
  const { t } = useTranslation();
  return useCallback(
    async (agent: AggregatedAgent, action: (chat: AggregatedAgent) => void) => {
      const entry = agent.native;
      if (!entry) {
        action(agent);
        return;
      }
      const key = JSON.stringify([agent.serverId, agent.id]);
      if (opening.has(key)) return;
      opening.add(key);
      try {
        if (
          entry.nativeArchived &&
          !(await confirmDialog({
            title: t("sidebar.archived.unarchive"),
            message: t("controlCenter.restoreHint"),
            confirmLabel: t("sidebar.archived.unarchive"),
            cancelLabel: t("common.actions.cancel"),
          }))
        )
          return;
        const client = currentClient(agent.serverId);
        const linked = await client.importAgent({
          providerId: entry.providerId,
          providerHandleId: entry.providerHandleId,
          cwd: entry.cwd,
        });
        if (currentClient(agent.serverId) !== client) return;
        forgetNativeEntry(agent.serverId, agent.id);
        action({ ...agent, id: linked.id, workspaceId: linked.workspaceId, native: undefined });
      } catch {
        toast?.error(t("importSession.status.failedImport"));
      } finally {
        opening.delete(key);
      }
    },
    [t, toast],
  );
}
