import { describe, it, expect } from "vitest";
import { selectPreview } from "./releases";

function release(code: number) {
  return {
    tag_name: "mt-pad-" + code,
    name: "MoodyTiger Agent OS 0.22.4",
    prerelease: true,
    draft: false,
    assets: [
      {
        name: "MoodyTiger-Agent-OS-" + code + "-arm64.apk",
        state: "uploaded",
        size: 12345678,
        digest: "sha256:" + "ab".repeat(32),
      },
    ],
  };
}

describe("tablet preview updates", () => {
  it("selects the newest complete ARM64 build regardless of publication order", () => {
    expect(selectPreview([release(22006), release(22004), release(22005)], 22003)).toEqual({
      code: 22006,
      version: "0.22.4",
      size: 12345678,
      sha256: "ab".repeat(32),
    });
  });
  it("never offers a reinstall or downgrade", () => {
    expect(selectPreview([release(22004), release(22003)], 22004)).toBeNull();
  });
  it("ignores unrelated releases, drafts and non-preview assets", () => {
    const good = release(22004);
    const other = release(22005);
    expect(
      selectPreview(
        [
          good,
          { ...other, tag_name: "v1.0.0" },
          { ...other, draft: true },
          { ...other, prerelease: false },
        ],
        22003,
      )?.code,
    ).toBe(22004);
  });
  it("distinguishes missing or damaged downloads from an up-to-date result", () => {
    const item = release(22005);
    for (const change of [
      { name: "other.apk" },
      { state: "starter" },
      { size: 0 },
      { size: 600000000 },
      { digest: "sha256:1234" },
      { digest: null },
    ]) {
      expect(() =>
        selectPreview(
          [release(22004), { ...item, assets: [{ ...item.assets[0], ...change }] }],
          22004,
        ),
      ).toThrow();
    }
    expect(() => selectPreview([], 22003)).toThrow();
    expect(() => selectPreview({ message: "rate limited" }, 22003)).toThrow();
  });
});
