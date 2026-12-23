import Constants from "expo-constants";
import { requireOptionalNativeModule } from "expo-modules-core";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { SettingsRow } from "@/components/settings";
import { Button } from "@/components/ui/button";
import { createUpdater, type Installer } from "./controller";

const installer =
  Constants.expoConfig?.android?.package === "com.moodytiger.agentos.preview"
    ? requireOptionalNativeModule<Installer>("MoodyTigerUpdates")
    : null;
const sharedUpdater = installer ? createUpdater(installer) : null;

export function AndroidUpdateRow() {
  return sharedUpdater ? <PreviewUpdate updater={sharedUpdater} /> : null;
}

function PreviewUpdate({ updater }: { updater: ReturnType<typeof createUpdater> }) {
  const { t } = useTranslation();
  const state = useStore(updater.store);
  useEffect(() => {
    if (updater.store.getState().phase === "idle") void updater.run();
  }, [updater]);

  function copy() {
    switch (state.phase) {
      case "checking":
        return { label: t("settings.about.updates.checking"), busy: true };
      case "current":
        return { hint: t("desktop.updates.status.upToDate") };
      case "checkFailed":
        return { error: t("settings.about.updates.checkFailed") };
      case "available":
        return {
          hint:
            t("desktop.updates.status.downloadAvailableWithVersion", {
              version: state.file.version,
            }) +
            " · " +
            Math.ceil(state.file.size / 1048576) +
            " MB",
          label: t("settings.about.updates.download"),
        };
      case "downloading":
        return {
          label: t("settings.about.updates.downloading"),
          busy: true,
          hint: t("desktop.updates.status.downloadingVersionProgress", {
            version: state.file.version,
            percent: state.percent,
          }),
        };
      case "permission":
        return {
          label: t("settings.about.updates.installConfirm"),
          hint: t("settings.about.updates.allowInstall"),
        };
      case "ready":
        return {
          label: t("settings.about.updates.installConfirm"),
          hint: t("settings.about.updates.readyToInstall", { version: state.file.version }),
        };
      case "installing":
        return { label: t("settings.about.updates.installing"), busy: true };
      case "downloadFailed":
      case "installFailed":
        return { label: t("schedules.retry"), error: t(`settings.about.updates.${state.phase}`) };
      default:
        return {};
    }
  }
  const { label, hint, busy, error } = copy();
  return (
    <SettingsRow label={t("settings.about.updates.label")} hint={hint} error={error}>
      <Button
        variant={label ? "default" : "outline"}
        onPress={updater.run}
        disabled={busy}
        testID="android-preview-update"
      >
        {label ?? t("settings.about.updates.androidCheck")}
      </Button>
    </SettingsRow>
  );
}
