import { z } from "zod";

export interface Preview {
  code: number;
  version: string;
  size: number;
  sha256: string;
}

const release = z.object({
  draft: z.literal(false),
  prerelease: z.literal(true),
  tag_name: z.string().regex(/^mt-pad-[1-9][0-9]{0,9}$/),
  assets: z.array(z.unknown()),
  name: z.string().nullable(),
});
const asset = z.object({
  name: z.string(),
  state: z.literal("uploaded"),
  size: z
    .number()
    .int()
    .positive()
    .max(512 * 1024 * 1024),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});

// The channel is independent of upstream Paseo releases. Compare Android version codes,
// including when a release has been re-published with an older build.
export function selectPreview(payload: unknown, installed: number): Preview | null {
  const rows = z.array(z.unknown()).parse(payload);
  const candidates = rows.flatMap((row) => {
    const parsed = release.safeParse(row);
    if (!parsed.success) return [];
    const code = Number(parsed.data.tag_name.slice("mt-pad-".length));
    return code <= 2100000000 ? [{ code, ...parsed.data }] : [];
  });
  const latest = candidates.sort((a, b) => b.code - a.code)[0];
  if (!latest) throw new Error("No tablet preview release");
  const file = latest.assets
    .map((item) => asset.safeParse(item).data)
    .find((item) => item?.name === `MoodyTiger-Agent-OS-${latest.code}-arm64.apk`);
  if (!file) throw new Error("Missing or invalid preview APK");
  if (latest.code <= installed) return null;
  const version =
    latest.name?.match(/^MoodyTiger Agent OS ([0-9]+\.[0-9]+\.[0-9]+)$/)?.[1] ??
    String(latest.code);
  return { code: latest.code, version, size: file.size, sha256: file.digest.slice(7) };
}

export async function checkPreview(installed: number) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(
      "https://api.github.com/repos/Dominic-haha/paseo/releases?per_page=100",
      {
        headers: { Accept: "application/vnd.github+json", "Cache-Control": "no-cache" },
        signal: controller.signal,
      },
    );
    if (!response.ok) throw new Error("Release service unavailable");
    return selectPreview(await response.json(), installed);
  } finally {
    clearTimeout(timeout);
  }
}
