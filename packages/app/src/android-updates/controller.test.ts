import { describe, it, expect, vi } from "vitest";
import { createUpdater } from "./controller";
const file = { code: 22004, version: "0.22.4", size: 1024, sha256: "a".repeat(64) };
function fixture() {
  const remove = vi.fn();
  let progress = (event: { percent: number }) => {
    void event;
  };
  const native = {
    installedCode: 22003,
    addListener: vi.fn((_event: "progress", listener: typeof progress) => {
      progress = listener;
      return { remove };
    }),
    download: vi.fn(async () => {}),
    install: vi.fn(async () => true),
  };
  const check = vi.fn(async (): Promise<typeof file | null> => file);
  const { store, run } = createUpdater(native, check);
  return {
    run,
    state: store.getState,
    check,
    native,
    remove,
    progress: (percent: number) => progress({ percent }),
  };
}
describe("tablet update flow", () => {
  it("checks without downloading and requires separate actions to download and install", async () => {
    const f = fixture();
    await f.run();
    expect(f.check).toHaveBeenCalledWith(22003);
    expect(f.state().phase).toBe("available");
    expect(f.native.download).not.toHaveBeenCalled();
    const download = f.run();
    f.progress(37);
    expect(f.state()).toMatchObject({ phase: "downloading", percent: 37 });
    await Promise.all([download, f.run()]);
    expect(f.native.download).toHaveBeenCalledExactlyOnceWith(file.code, file.size, file.sha256);
    expect(f.remove).toHaveBeenCalledOnce();
    expect(f.native.install).not.toHaveBeenCalled();
    f.native.install.mockResolvedValueOnce(false);
    await f.run();
    expect(f.state().phase).toBe("permission");
    await f.run();
    expect(f.native.install).toHaveBeenCalledWith(file.code, file.size, file.sha256);
    expect(f.state().phase).toBe("ready");
  });
  it("keeps check failures distinct from no update", async () => {
    const f = fixture();
    f.check.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(null);
    await f.run();
    expect(f.state().phase).toBe("checkFailed");
    await f.run();
    expect(f.state().phase).toBe("current");
  });
  it("never installs a rejected download and recovers from a missing cached APK", async () => {
    const f = fixture();
    await f.run();
    f.native.download.mockRejectedValueOnce(new Error());
    await f.run();
    expect(f.state().phase).toBe("downloadFailed");
    expect(f.native.install).not.toHaveBeenCalled();
    await f.run();
    f.native.install.mockRejectedValueOnce(new Error());
    await f.run();
    expect(f.state().phase).toBe("installFailed");
    await f.run();
    expect(f.state().phase).toBe("ready");
    expect(f.native.download).toHaveBeenCalledTimes(3);
  });
});
