import { requireOptionalNativeModule } from "expo-modules-core";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { isAgentOS } from "@/brand/mobile";
import { isNative } from "@/constants/platform";

interface BackgroundSync {
  setEnabled(enabled: boolean): Promise<void>;
  addListener(event: "onSyncTick" | "onNetworkChange", callback: () => void): { remove(): void };
}

const native =
  isAgentOS && isNative ? requireOptionalNativeModule<BackgroundSync>("MTBackgroundSync") : null;

// One foreground service per app, even when several computers are paired.
// Retain it across a temporary network loss, but never start from the background.
export function useBackgroundSync(paired: boolean, online: boolean) {
  const started = useRef(false);
  useEffect(() => {
    if (!native) return;
    const apply = (enabled: boolean) => {
      started.current = enabled;
      void native.setEnabled(enabled).catch(() => {
        started.current = false;
      });
    };
    if (!paired) {
      if (started.current) apply(false);
      return;
    }
    if (!online && !started.current) return;
    if (AppState.currentState === "active" && !started.current) apply(true);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") apply(true);
    });
    return () => subscription.remove();
  }, [online, paired]);

  useEffect(
    () => () => {
      if (started.current) {
        started.current = false;
        void native?.setEnabled(false).catch(() => {});
      }
    },
    [],
  );
}

export function observeBackgroundSync(refresh: () => void) {
  // Android pauses React Native timers when the activity stops.
  return native?.addListener("onSyncTick", refresh);
}

export function observeNetworkChanges(verify: () => void) {
  if (!native) return;
  const subscription = native.addListener("onNetworkChange", verify);
  return () => subscription.remove();
}
