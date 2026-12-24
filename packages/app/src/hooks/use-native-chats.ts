import { observeBackgroundSync } from "./background-sync";
import type { RecentProviderSessionDescriptorPayload as NativeChat } from "@getpaseo/protocol/messages";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { useEffect } from "react";
import { AppState } from "react-native";
import { create } from "zustand";
import { useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { refreshNativeChats } from "./native-chat-directory";

export interface Catalog {
  entries: Map<string, NativeChat>;
  partial: boolean;
}
const EMPTY: ReadonlyMap<string, Catalog> = new Map();
export const useNativeChats = create<ReadonlyMap<string, Catalog>>(() => EMPTY);

export function forgetNativeEntry(serverId: string, id: string) {
  const current = useNativeChats.getState();
  const catalog = current.get(serverId);
  if (!catalog?.entries.has(id)) return;
  const entries = new Map(catalog.entries);
  entries.delete(id);
  useNativeChats.setState(new Map(current).set(serverId, { ...catalog, entries }), true);
}

// One owner per connected host, independent of sidebar visibility. No
// conversation text or directory snapshot is persisted to tablet storage.
export function useNativeChatSync(serverId: string, client: DaemonClient) {
  const online = useHostRuntimeIsConnected(serverId);
  useEffect(() => {
    if (!online) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loading = false;
    let resumePending = false;
    let initial = true;
    const refresh = async (background = false) => {
      if (
        loading ||
        abort.signal.aborted ||
        (!background && AppState.currentState === "background")
      )
        return;
      loading = true;
      clearTimeout(timer);
      try {
        await refreshNativeChats(
          client,
          abort.signal,
          ({ entries, failed }) => {
            const current = useNativeChats.getState();
            for (const [id, chat] of current.get(serverId)?.entries ?? []) {
              if (failed.has(chat.providerId) && !entries.has(id)) entries.set(id, chat);
            }
            useNativeChats.setState(
              new Map(current).set(serverId, { entries, partial: failed.size > 0 }),
              true,
            );
          },
          () => initial && !background && !resumePending && AppState.currentState !== "background",
        );
        initial = false;
      } catch {
        if (!abort.signal.aborted) {
          const current = useNativeChats.getState();
          const entries = current.get(serverId)?.entries ?? new Map<string, NativeChat>();
          useNativeChats.setState(new Map(current).set(serverId, { entries, partial: true }), true);
        }
      } finally {
        loading = false;
        if (!abort.signal.aborted) {
          if (resumePending && AppState.currentState === "active") {
            resumePending = false;
            void refresh();
          } else {
            timer = setTimeout(() => void refresh(), 25000);
          }
        }
      }
    };
    void refresh();
    const background = observeBackgroundSync(() => void refresh(true));
    const subscription = AppState.addEventListener("change", (state) => {
      resumePending = state === "active" && loading;
      if (state === "active" && !loading) void refresh();
    });
    return () => {
      abort.abort();
      clearTimeout(timer);
      subscription.remove();
      background?.remove();
      const next = new Map(useNativeChats.getState());
      next.delete(serverId);
      useNativeChats.setState(next, true);
    };
  }, [serverId, client, online]);
}
