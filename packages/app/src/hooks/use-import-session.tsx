import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ImportSessionSheet } from "@/components/import-session-sheet";
import { useHostChooser } from "@/hosts/host-chooser";
import { useDirectoryDemand } from "@/hooks/use-directory-demand";
import { useSessionStore } from "@/stores/session-store";
import { confirmDialog } from "@/utils/confirm-dialog";
import { useOptionalToast } from "@/contexts/toast-context";
import {
  HistoryActionError,
  pullProviderHistory,
  type LinkedSession,
  type HistoryAgent,
} from "@/components/host-history";
import { planTimelineResumeFetch } from "@/timeline/timeline-sync-plan";
import {
  getHostRuntimeStore,
  useHostRuntimeClient,
  useHostRuntimeIsConnected,
} from "@/runtime/host-runtime";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { useOpenProject } from "@/hooks/use-open-project";

const emptyAgents = new Map<string, HistoryAgent>();

interface UseImportSessionOptions {
  history?: boolean;
  serverId?: string;
  cwd?: string;
  workspaceId?: string;
  /** Each import gets a fresh workspace instead of joining the one open at its directory. */
  newWorkspace?: boolean;
}

interface UseImportSessionResult {
  open: () => void;
  sheet: ReactNode;
}

interface ImportedAgentTarget {
  id: string;
  cwd: string;
}

/**
 * Sends the user to an agent that belongs to a workspace other than the one they
 * are looking at. The imported session's own directory decides the destination,
 * so the project has to exist before the route can resolve.
 */
export function useNavigateToImportedAgent(
  serverId: string | null | undefined,
): (agent: ImportedAgentTarget) => Promise<void> {
  const normalizedServerId = serverId?.trim() || null;
  const openProject = useOpenProject(normalizedServerId);

  return useCallback(
    async (agent: ImportedAgentTarget) => {
      if (!normalizedServerId) return;
      const project = await openProject(agent.cwd);
      if (project.ok) {
        navigateToAgent({ serverId: normalizedServerId, agentId: agent.id });
      }
    },
    [normalizedServerId, openProject],
  );
}

export function useImportSession({
  serverId,
  cwd,
  workspaceId,
  newWorkspace,
  history = false,
}: UseImportSessionOptions = {}): UseImportSessionResult {
  const { t } = useTranslation();
  const chooseHost = useHostChooser();
  const [importServerId, setImportServerId] = useState<string | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const client = useHostRuntimeClient(importServerId ?? "");
  const navigateToImportedAgent = useNavigateToImportedAgent(importServerId);

  const historyHost = history && isSheetOpen ? importServerId : null;
  useDirectoryDemand(historyHost);
  const connected = useHostRuntimeIsConnected(historyHost ?? "");
  const agents = useSessionStore((state) =>
    historyHost ? state.sessions[historyHost]?.agents : undefined,
  );
  const toast = useOptionalToast();
  const resume = useCallback(
    async (target: LinkedSession, sync: boolean) => {
      if (!historyHost || !connected || !client)
        throw new HistoryActionError(t("workspace.terminal.hostDisconnected"));
      const agentId = target.agentId;
      if (sync) {
        // Compact directory rows can omit persistence. Resolve only the selected
        // chat and pin its current handle across the confirmation dialog.
        const sessionId =
          target.sessionId ?? (await client.fetchAgent(agentId))?.agent.persistence?.sessionId;
        if (!sessionId) throw new HistoryActionError(t("importSession.unavailable"));
        const confirmed = await confirmDialog({
          title: t("importSession.pull"),
          message: t("importSession.pullHint"),
          confirmLabel: t("importSession.pull"),
          cancelLabel: t("common.actions.cancel"),
        });
        if (!confirmed) return false;
        const result = await pullProviderHistory(client, { ...target, sessionId });
        if (result === "blocked") throw new HistoryActionError(t("importSession.unavailable"));
        if (result === "diverged")
          throw new HistoryActionError(t("workspace.tabs.toasts.reloadedAgentHistoryDiverged"));
        const cursor = useSessionStore
          .getState()
          .sessions[historyHost]?.agentTimelineCursor.get(agentId);
        await getHostRuntimeStore().fetchAgentTimeline(
          historyHost,
          agentId,
          planTimelineResumeFetch(cursor),
        );
        toast?.show(t("workspace.tabs.toasts.reloadedAgent"), { variant: "success" });
      }
      navigateToAgent({ serverId: historyHost, agentId, asTab: true });
      return true;
    },
    [client, connected, historyHost, t, toast],
  );

  const openForHost = useCallback((chosenServerId: string) => {
    setImportServerId(chosenServerId);
    setIsSheetOpen(true);
  }, []);

  const open = useCallback(() => {
    if (serverId) {
      openForHost(serverId);
      return;
    }
    chooseHost({
      title: history ? t("importSession.history") : t("importSession.chooseHostTitle"),
      onChooseHost: openForHost,
    });
  }, [chooseHost, openForHost, serverId, t, history]);

  const hostHistory = useMemo(
    () => (history ? { agents: agents ?? emptyAgents, resume } : undefined),
    [history, agents, resume],
  );
  const close = useCallback(() => setIsSheetOpen(false), []);

  return {
    open,
    sheet: (
      <ImportSessionSheet
        key={importServerId}
        history={hostHistory}
        visible={isSheetOpen}
        client={client}
        serverId={importServerId}
        cwd={cwd}
        workspaceId={workspaceId}
        newWorkspace={newWorkspace}
        onClose={close}
        onImported={navigateToImportedAgent}
      />
    ),
  };
}
