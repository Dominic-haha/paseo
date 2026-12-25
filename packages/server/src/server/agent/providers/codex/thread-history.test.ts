import { describe, expect, test, vi } from "vitest";

import { chmod, mkdir, writeFile, appendFile } from "node:fs/promises";
import { createTempDir, removeTempDir } from "../../../../test-utils/temp-dir.js";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocketServer, type WebSocket } from "ws";
import {
  followQueuedTurn,
  queueDesktopTurn,
  watchDesktopRollout,
  writerConflict,
} from "./desktop-queue.js";
import { createTestLogger } from "../../../../test-utils/test-logger.js";
import type { AgentSession, AgentStreamEvent } from "../../agent-sdk-types.js";
import { CodexAppServerAgentClient } from "../codex-app-server-agent.js";
import {
  createFakeCodexAppServer,
  type FakeCodexAppServer,
  type FakeCodexHistoryOptions,
  type FakeCodexHistoryThread,
  fakeCodexThreadHistory,
} from "./test-utils/fake-app-server.js";

function userItem(id: string, text: string) {
  return { type: "userMessage", id, content: [{ type: "text", text }] };
}

function agentItem(id: string, text: string) {
  return { type: "agentMessage", id, text };
}

async function openCodexThread(
  thread: FakeCodexHistoryThread,
  options?: FakeCodexHistoryOptions,
): Promise<{ appServer: FakeCodexAppServer; session: AgentSession }> {
  const appServer = createFakeCodexAppServer(
    fakeCodexThreadHistory({ "saved-thread": thread }, options),
  );
  const provider = new CodexAppServerAgentClient(
    createTestLogger(),
    {
      command: { mode: "replace", argv: ["codex-must-not-run-in-this-test"] },
    },
    {
      appServerProcess: {
        resolvePrefix: async () => ({ command: "codex", args: [] }),
        spawn: () => appServer.child,
      },
    },
  );
  const internals = provider as unknown as {
    goalsEnabledPromise: Promise<boolean> | null;
    autoReviewEnabledPromise: Promise<boolean> | null;
  };
  internals.goalsEnabledPromise = Promise.resolve(false);
  internals.autoReviewEnabledPromise = Promise.resolve(false);
  const session = await provider.resumeSession({ sessionId: "saved-thread" });
  return { appServer, session };
}

async function readHistory(session: AgentSession): Promise<AgentStreamEvent[]> {
  const events: AgentStreamEvent[] = [];
  for await (const event of session.streamHistory()) events.push(event);
  return events;
}

function timelineItems(events: AgentStreamEvent[]) {
  return events.flatMap((event) => (event.type === "timeline" ? [event.item] : []));
}

function historyRequests(appServer: FakeCodexAppServer) {
  return appServer
    .requests()
    .filter(
      (request) =>
        request.method === "thread/read" ||
        request.method === "thread/turns/list" ||
        request.method === "thread/items/list",
    )
    .map((request) => ({ method: request.method, params: request.params }));
}

describe("Codex thread history", () => {
  test("loads a paginated thread through pages", async () => {
    const answers = Array.from({ length: 150 }, (_, index) =>
      agentItem(`agent-${index}`, `Answer ${index}`),
    );
    const { appServer, session } = await openCodexThread({
      historyMode: "paginated",
      turns: [
        {
          id: "turn-1",
          startedAt: 1_778_832_941,
          completedAt: 1_778_833_000,
          items: [userItem("user-1", "First"), ...answers.slice(0, 120)],
        },
        {
          id: "turn-2",
          startedAt: 1_778_833_094,
          completedAt: 1_778_833_100,
          items: [userItem("user-2", "Second"), ...answers.slice(120)],
        },
      ],
    });
    try {
      const events = await readHistory(session);

      expect(timelineItems(events)).toEqual([
        { type: "user_message", text: "First", messageId: "user-1" },
        ...answers.slice(0, 120).map((answer) => ({
          type: "assistant_message",
          text: answer.text,
          messageId: answer.id,
        })),
        { type: "user_message", text: "Second", messageId: "user-2" },
        ...answers.slice(120).map((answer) => ({
          type: "assistant_message",
          text: answer.text,
          messageId: answer.id,
        })),
      ]);
      const timestamps = events.flatMap((event) =>
        event.type === "timeline" ? [event.timestamp] : [],
      );
      expect(timestamps[0]).toBe("2026-05-15T08:15:41.000Z");
      expect(timestamps[1]).toBe("2026-05-15T08:16:40.000Z");
      expect(timestamps[121]).toBe("2026-05-15T08:18:14.000Z");
      const requests = historyRequests(appServer);
      expect(requests).not.toContainEqual(
        expect.objectContaining({ params: expect.objectContaining({ includeTurns: true }) }),
      );
      const itemPages = requests.filter((request) => request.method === "thread/items/list");
      expect(itemPages.length).toBeGreaterThan(1);
      for (const page of itemPages) {
        expect(page.params).toMatchObject({ threadId: "saved-thread", sortDirection: "asc" });
        expect((page.params as { limit: number }).limit).toBeLessThanOrEqual(100);
      }
    } finally {
      await session.close();
    }
    appServer.assertNoErrors();
  });

  test("loads a paginated thread whose full read Codex 0.145 rejects", async () => {
    const { appServer, session } = await openCodexThread({
      historyMode: "paginated",
      turns: [{ id: "turn-1", items: [userItem("user-1", "Hello"), agentItem("agent-1", "Hi")] }],
    });
    try {
      expect(timelineItems(await readHistory(session))).toEqual([
        { type: "user_message", text: "Hello", messageId: "user-1" },
        { type: "assistant_message", text: "Hi", messageId: "agent-1" },
      ]);
    } finally {
      await session.close();
    }
    appServer.assertNoErrors();
  });

  test("a page too big to send retries smaller pages, then warns at the item that cannot fit", async () => {
    const answers = Array.from({ length: 120 }, (_, index) =>
      agentItem(`agent-${index}`, `Answer ${index}`),
    );
    const { appServer, session } = await openCodexThread(
      {
        historyMode: "paginated",
        turns: [
          { id: "turn-1", items: [userItem("user-1", "One"), ...answers] },
          { id: "turn-2", items: [userItem("user-2", "Two"), agentItem("huge", "never sent")] },
        ],
      },
      { oversizedItemIds: ["huge"] },
    );
    const loaded = [
      { type: "user_message", text: "One", messageId: "user-1" },
      ...answers.map((answer) => ({
        type: "assistant_message",
        text: answer.text,
        messageId: answer.id,
      })),
      { type: "user_message", text: "Two", messageId: "user-2" },
      {
        type: "notification",
        level: "warning",
        message: "The rest of this Codex thread's history is too large to load.",
      },
    ];
    try {
      expect(timelineItems(await readHistory(session))).toEqual(loaded);
      // Each oversized page retries the same cursor at half the size until it fits.
      expect(
        historyRequests(appServer)
          .filter((request) => request.method === "thread/items/list")
          .map((request) => (request.params as { limit: number }).limit),
      ).toEqual([100, 100, 50, 25, 12, 12, 6, 6, 3, 3, 1, 1]);
      // The oversized reply failed only its own request; the session still answers.
      expect(timelineItems(await readHistory(session))).toEqual(loaded);
    } finally {
      await session.close();
    }
    appServer.assertNoErrors();
  });

  test("loads a legacy thread that fits in one read", async () => {
    const { appServer, session } = await openCodexThread({
      historyMode: "legacy",
      turns: [{ id: "turn-1", items: [userItem("user-1", "Hello"), agentItem("agent-1", "Hi")] }],
    });
    try {
      expect(timelineItems(await readHistory(session))).toEqual([
        { type: "user_message", text: "Hello", messageId: "user-1" },
        { type: "assistant_message", text: "Hi", messageId: "agent-1" },
      ]);
      expect(historyRequests(appServer).map((request) => request.method)).not.toContain(
        "thread/items/list",
      );
    } finally {
      await session.close();
    }
    appServer.assertNoErrors();
  });

  test("a legacy thread too big for one read shows the migration command", async () => {
    const { appServer, session } = await openCodexThread(
      {
        historyMode: "legacy",
        turns: [{ id: "turn-1", items: [userItem("user-1", "Hello"), agentItem("huge", "x")] }],
      },
      { oversizedItemIds: ["huge"] },
    );
    const migrationRow = {
      type: "notification",
      level: "warning",
      message: expect.stringContaining("codex migrate-rollouts --apply --thread saved-thread"),
    };
    try {
      expect(timelineItems(await readHistory(session))).toEqual([migrationRow]);
      // The session stays up for the user to prompt until they archive it to migrate.
      expect(timelineItems(await readHistory(session))).toEqual([migrationRow]);
    } finally {
      await session.close();
    }
    appServer.assertNoErrors();
  });
});

describe("Codex desktop writer", () => {
  const thread = "6f17c123-ce46-445c-865f-980047f21d0d";
  const prompt = { type: "userMessage", clientId: "mobile" };
  const turn = {
    id: "native",
    items: [prompt, { type: "agentMessage", text: "answer" }],
    status: "completed",
  };

  test("requires an exact native writer conflict", () => {
    expect(writerConflict(thread, `thread ${thread} already has an active writer: busy`)).toBe(
      true,
    );
    expect(writerConflict(thread, "thread other already has an active writer")).toBe(false);
    expect(writerConflict(thread, "failed to resume")).toBe(false);
  });
  test("enqueues once without altering the native model or permissions and rejects a mismatched receipt", async () => {
    const request = vi
      .fn()
      .mockResolvedValue({ queuedSubmission: { id: "one", clientUserMessageId: "other" } });
    await expect(queueDesktopTurn({ request }, thread, "hello", "mobile")).rejects.toThrow(
      /未确认/,
    );
    expect(request).toHaveBeenCalledExactlyOnceWith("thread/queue/add", {
      threadId: thread,
      input: [{ type: "text", text: "hello" }],
      clientUserMessageId: "mobile",
    });
  });
  test("waits through unrelated and partially persisted turns for the exact client id", async ({
    onTestFinished,
  }) => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const request = vi
      .fn()
      .mockResolvedValueOnce({ data: [{ ...turn, items: [{ ...prompt, clientId: "different" }] }] })
      .mockResolvedValueOnce({
        data: [{ ...turn, items: [prompt], status: "interrupted", completedAt: null }],
      })
      .mockResolvedValueOnce({ data: [turn] });
    const result = followQueuedTurn({ request }, thread, "mobile", new AbortController().signal);
    await vi.advanceTimersByTimeAsync(1200);
    expect(await result).toEqual(turn);
    expect(request).toHaveBeenCalledTimes(3);
  });
  test.skipIf(process.platform !== "darwin")(
    "routes only to an exact, local loaded owner and never retries an uncertain submission",
    async () => {
      const home = await createTempDir("mt-");
      const dir = join(home, "mt-relay");
      const file = join(dir, "desktop.sock");
      const server = createServer();
      const wss = new WebSocketServer({ server });
      let loaded: string[] = [];
      let count = 0;
      let cwd = home;
      const fallback = vi
        .fn()
        .mockResolvedValue({ queuedSubmission: { id: "queued", clientUserMessageId: "mobile" } });
      function accept(socket: WebSocket) {
        socket.on("message", (raw) => {
          const { id, method, params } = JSON.parse(raw.toString());
          if (method === "initialized") return;
          let result: unknown;
          if (method === "initialize") result = { codexHome: home };
          if (method === "thread/loaded/list") result = { data: loaded };
          if (method === "thread/read") result = { thread: { cwd, id: thread } };
          if (method === "thread/queue/add") {
            count++;
            if (count === 2) {
              socket.close();
              return;
            }
            result = {
              queuedSubmission: { id: "one", clientUserMessageId: params.clientUserMessageId },
            };
          }
          socket.send(JSON.stringify({ id, result }));
        });
      }
      wss.on("connection", accept);
      try {
        await mkdir(dir, { mode: 0o700 });
        server.listen(file);
        await once(server, "listening");
        await chmod(file, 0o600);
        const post = () =>
          queueDesktopTurn({ request: fallback }, thread, "hello", "mobile", { home, cwd: home });
        await post();
        loaded = [thread];
        cwd = dir;
        await post();
        cwd = home;
        await chmod(dir, 0o755);
        await post();
        expect(fallback).toHaveBeenCalledTimes(3);
        expect(count).toBe(0);
        await chmod(dir, 0o700);
        await post();
        expect(count).toBe(1);
        await expect(post()).rejects.toThrow(/未确认/);
        expect(count).toBe(2);
        expect(fallback).toHaveBeenCalledTimes(3);
      } finally {
        for (const socket of wss.clients) socket.terminate();
        wss.close();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await removeTempDir(home);
      }
    },
  );

  test("wakes on local rollout writes and stops waiting when canceled", async () => {
    const home = await createTempDir("codex-queue-");
    const controller = new AbortController();
    try {
      const dir = join(home, "sessions", "2026", "01", "01");
      await mkdir(dir, { recursive: true });
      const file = join(dir, `rollout-start-${thread}.jsonl`);
      await writeFile(file, "");
      const request = vi.fn().mockResolvedValue({ thread: { id: thread, path: file } });
      expect(
        await watchDesktopRollout({ request }, thread, join(home, "other"), controller.signal),
      ).toBeUndefined();
      const tracking = await watchDesktopRollout({ request }, thread, home, controller.signal);
      if (!tracking) throw new Error("rollout not watched");
      const wake = tracking.wait(30000);
      await appendFile(file, "{}\n");
      await wake;
      const pending = tracking.wait(30000);
      controller.abort();
      await expect(pending).rejects.toThrow();
      tracking.close();
    } finally {
      controller.abort();
      await removeTempDir(home);
    }
  });
  test("sends finished messages before the desktop turn ends, once and in order", async () => {
    const user = { ...prompt, id: "u", completedAtMs: 1 };
    const first = { type: "agentMessage", id: "a", text: "first", completedAtMs: 2 };
    const final = { type: "agentMessage", id: "b", text: "done", completedAtMs: 3 };
    const partial = {
      ...turn,
      status: "interrupted",
      completedAt: null,
      items: [user, first, { ...final, completedAtMs: null }],
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce({ data: [partial] })
      .mockResolvedValueOnce({ data: [partial] })
      .mockResolvedValueOnce({ data: [{ ...turn, items: [user, first, final] }] });
    const publish = vi.fn().mockResolvedValue(undefined);
    await followQueuedTurn({ request }, thread, "mobile", new AbortController().signal, {
      publish,
      wait: async () => {
        expect(publish.mock.calls).toEqual([
          [user, "native"],
          [first, "native"],
        ]);
      },
    });
    expect(publish.mock.calls).toEqual([
      [user, "native"],
      [first, "native"],
      [final, "native"],
    ]);
  });
  test("never continues publishing a changed desktop message sequence", async () => {
    const user = { ...prompt, id: "u", completedAtMs: 1 };
    const request = vi
      .fn()
      .mockResolvedValueOnce({ data: [{ ...turn, status: "inProgress", items: [user] }] })
      .mockResolvedValueOnce({ data: [{ ...turn, items: [{ ...user, id: "other" }] }] });
    const publish = vi.fn().mockResolvedValue(undefined);
    await expect(
      followQueuedTurn({ request }, thread, "mobile", new AbortController().signal, {
        publish,
        wait: async () => {},
      }),
    ).rejects.toThrow(/未确认/);
    expect(publish).toHaveBeenCalledTimes(1);
  });
  test("ambiguous queue echoes never claim another turn or re-submit", async () => {
    const request = vi.fn().mockResolvedValue({ data: [turn, { ...turn, id: "duplicate" }] });
    await expect(
      followQueuedTurn({ request }, thread, "mobile", new AbortController().signal),
    ).rejects.toThrow(/未确认/);
    expect(request).toHaveBeenCalledOnce();
    await expect(
      followQueuedTurn({ request }, thread, "mobile", AbortSignal.abort()),
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledOnce();
  });
});
