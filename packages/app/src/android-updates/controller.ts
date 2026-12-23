import { createStore } from "zustand/vanilla";
import { checkPreview, type Preview } from "./releases";

type State =
  | { phase: "idle" | "checking" | "current" | "checkFailed" }
  | {
      phase:
        | "available"
        | "downloadFailed"
        | "ready"
        | "installing"
        | "permission"
        | "installFailed";
      file: Preview;
    }
  | { phase: "downloading"; file: Preview; percent: number };

export interface Installer {
  readonly installedCode: number;
  download(code: number, size: number, sha256: string): Promise<void>;
  install(code: number, size: number, sha256: string): Promise<boolean>;
  addListener(
    event: "progress",
    listener: (event: { percent: number }) => void,
  ): { remove(): void };
}

// Keep a single transfer if the user leaves About to work or to grant install permission.
export function createUpdater(native: Installer, check = checkPreview) {
  const store = createStore<State>(() => ({ phase: "idle" }));
  const set = (state: State) => store.setState(state, true);
  async function run() {
    const state = store.getState();
    switch (state.phase) {
      case "checking":
      case "downloading":
      case "installing":
        return;
      case "ready":
      case "permission": {
        const { file } = state;
        set({ phase: "installing", file });
        try {
          const opened = await native.install(file.code, file.size, file.sha256);
          // Android owns the final confirmation. Cancel leaves the verified APK available.
          set({ phase: opened ? "ready" : "permission", file });
        } catch {
          set({ phase: "installFailed", file });
        }
        break;
      }
      case "available":
      case "downloadFailed":
      case "installFailed": {
        const { file } = state;
        set({ phase: "downloading", file, percent: 0 });
        const sub = native.addListener("progress", ({ percent }) =>
          set({ phase: "downloading", file, percent }),
        );
        try {
          await native.download(file.code, file.size, file.sha256);
          set({ phase: "ready", file });
        } catch {
          set({ phase: "downloadFailed", file });
        } finally {
          sub.remove();
        }
        break;
      }
      default:
        set({ phase: "checking" });
        try {
          const file = await check(native.installedCode);
          set(file ? { phase: "available", file } : { phase: "current" });
        } catch {
          set({ phase: "checkFailed" });
        }
    }
  }
  return { store, run };
}
