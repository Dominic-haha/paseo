import { expect, it, vi } from "vitest";
import { refreshNativeChats, readNativeChats, nativeTask } from "./native-chat-directory";

function entry(id: number) {
  return {
    providerId: "codex",
    providerHandleId: String(id),
    providerLabel: "Codex",
    title: "Chat " + id,
    cwd: "/test",
    firstPromptPreview: null,
    lastPromptPreview: null,
    lastActivityAt: "2026-12-22T00:00:00Z",
  };
}
it("reads the entire directory, deduplicates handles and preserves provider failures", async () => {
  const pages = [
    { entries: Array.from({ length: 200 }, (_, i) => entry(i)), nextCatalogOffset: 200 },
    {
      entries: [entry(199), entry(200), { ...entry(200), providerId: "claude" }],
      providerErrors: [{ provider: "offline", message: "Unavailable" }],
    },
  ];
  const fetchRecentProviderSessions = vi.fn(async () => ({ requestId: "test", ...pages.shift()! }));
  const dir = await readNativeChats({ fetchRecentProviderSessions }, new AbortController().signal);
  expect(dir.entries.size).toBe(202);
  expect(dir.failed.has("offline")).toBe(true);
  expect(fetchRecentProviderSessions).toHaveBeenNthCalledWith(2, {
    catalogOffset: 200,
    limit: 200,
  });
  expect(nativeTask(entry(200), "host", "Host").id).not.toBe("200");
});
it("rejects stale reads and non-advancing pages", async () => {
  const abort = new AbortController();
  const client = {
    fetchRecentProviderSessions: async () => ({
      requestId: "test",
      entries: [entry(1)],
      nextCatalogOffset: 1,
    }),
  };
  await expect(readNativeChats(client, abort.signal)).rejects.toThrow("Invalid history page");
  const request = readNativeChats(client, abort.signal);
  abort.abort();
  await expect(request).rejects.toThrow("cancelled");
});

it.each(["complete", "persistent", "background", "disconnect", "ready"])(
  "publishes a fast directory and bounds follow-up work (%s)",
  async (mode) => {
    const abort = new AbortController();
    const counts: number[] = [];
    let calls = 0;
    await refreshNativeChats(
      {
        fetchRecentProviderSessions: async () => {
          calls++;
          const waiting = mode !== "ready" && (calls === 1 || mode === "persistent");
          return {
            requestId: "test",
            entries: waiting ? [entry(1)] : [entry(1), entry(2)],
            providerErrors: waiting ? [{ provider: "slow", message: "pending" }] : [],
          };
        },
      },
      abort.signal,
      ({ entries }) => {
        counts.push(entries.size);
        if (mode === "disconnect") abort.abort();
      },
      () => mode !== "background",
    );
    const expected = {
      ready: [2],
      complete: [1, 2],
      persistent: [1, 1],
      background: [1],
      disconnect: [1],
    };
    expect(counts).toEqual(expected[mode as keyof typeof expected]);
    expect(calls).toBe(counts.length);
  },
);
