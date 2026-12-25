import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { createTempDir } from "../../../../test-utils/temp-dir.js";
import pino from "pino";
import { claudeProjectDirSync } from "./project-dir.js";
import { collectSessionTurnEvents } from "../test-utils/session-stream-adapter.js";
import { join } from "node:path";
import { vi } from "vitest";
import { desktopText, desktopLink, queueDesktopMessage } from "./desktop-link.js";
import {
  findInbox,
  MobileViewers,
  ownsViewer,
  rememberViewer,
  privateInbox,
  waitForInbox,
} from "./desktop-inbox.js";
import { followDesktopTurn, replayDesktopPrompt, rememberPeerDelivery } from "./desktop-turn.js";
import { describe, expect, test } from "vitest";

import { ClaudeAgentClient, extractUserMessageText } from "./agent.js";

describe("extractUserMessageText", () => {
  test("returns trimmed string content", () => {
    expect(extractUserMessageText("  Hello world  ")).toBe("Hello world");
  });

  test("combines multiple text blocks", () => {
    const content = [
      { type: "text", text: "First line" },
      { type: "text", text: "Second line" },
    ];

    expect(extractUserMessageText(content)).toBe("First line\n\nSecond line");
  });

  test("returns Claude slash command prompts without transcript tags", () => {
    const content =
      "<command-message>diagnose</command-message>\n<command-name>/diagnose</command-name>\n<command-args>recently the PR data does not update</command-args>";

    expect(extractUserMessageText(content)).toBe("/diagnose recently the PR data does not update");
  });

  test("returns the Claude slash command prompt when no args were recorded", () => {
    const content =
      "<command-message>caveman:caveman</command-message>\n<command-name>/caveman:caveman</command-name>";

    expect(extractUserMessageText(content)).toBe("/caveman:caveman");
  });

  test("returns null when no textual content is present", () => {
    const content = [
      { type: "image", source: "foo.png" },
      { type: "file", path: "bar.txt" },
    ];

    expect(extractUserMessageText(content)).toBeNull();
  });
});

describe("desktop handoff", () => {
  const sessionId = "00000000-1111-4111-8111-000000000000";
  const remote = "session_a12345678987654321";
  const text = "手机续聊";
  const row = (type: string, uuid: string, content: unknown, extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      sessionId,
      type,
      uuid,
      message: { content, stop_reason: type === "assistant" ? "end_turn" : null },
      ...extra,
    }) + "\n";

  test("receives only the new matched turn, including split UTF-8 and final text blocks", async () => {
    const dir = await createTempDir("mt-desktop-");
    const file = join(dir, "session.jsonl");
    await writeFile(file, row("user", "old", text) + row("assistant", "old-answer", "old"));
    const reply = Buffer.from(row("assistant", "a", "已处理"));
    const split = reply.indexOf("已") + 1;
    const events: unknown[] = [];
    const deliver = vi.fn(async () => {
      await appendFile(
        file,
        row("assistant", "unrelated", "old message") +
          row("user", "new", [{ type: "text", text }]) +
          row("assistant", "child", "child", { isSidechain: true }) +
          row("assistant", "foreign", "foreign", { sessionId: "other" }),
      );
      await appendFile(file, reply.subarray(0, split));
    });
    await followDesktopTurn({
      file,
      sessionId,
      text,
      signal: new AbortController().signal,
      deliver,
      onRecord: async (entry) => {
        if (entry.uuid === "new") {
          await appendFile(file, reply.subarray(split));
          await appendFile(file, row("assistant", "a", "已处理") + row("assistant", "b", "完成"));
        }
        events.push(entry.uuid);
      },
    });
    expect(events).toEqual(["new", "a", "b"]);
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  const handoffHeader = {
    type: "text",
    text:
      "<system-reminder>\nThis conversation is now continuing in the Claude desktop app (Code tab). The guidance below applies from here on:\n" +
      "x".repeat(24000) +
      "\n</system-reminder>\n\n",
  };

  test("matches Desktop's first human prompt after the SDK handoff in live and replay history", async () => {
    const dir = await createTempDir("mt-handoff-");
    const file = join(dir, "session.jsonl");
    await writeFile(file, "");
    const header = handoffHeader;
    const prompt = { type: "text", text };
    const user = row("user", "original", [header, prompt], { turnOrigin: "human" });
    const events: unknown[] = [];
    const input = {
      file,
      sessionId,
      text,
      signal: new AbortController().signal,
      deliver: () => appendFile(file, user + row("assistant", "response", "ok")),
      onRecord: async (entry: unknown) => {
        events.push(entry);
      },
    };
    await followDesktopTurn(input);
    const raw = JSON.parse(user);
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual(await replayDesktopPrompt(raw));
    expect(events[0]).toMatchObject({ uuid: "original", message: { content: [prompt] } });
    expect(raw.message.content).toEqual([header, prompt]);
    await expect(followDesktopTurn({ ...input, text: "different" })).rejects.toThrow("重复发送");
    for (const other of [
      { ...raw, turnOrigin: "sdk" },
      { ...raw, isMeta: true },
      { ...raw, message: { content: [header] } },
      {
        ...raw,
        message: {
          content: [
            { type: "text", text: "<system-reminder>ordinary text</system-reminder>" },
            prompt,
          ],
        },
      },
    ]) {
      expect(await replayDesktopPrompt(other)).toBe(other);
    }
  });

  test("matches only the queued peer text, ignoring other metadata and rejecting mismatched peers", async () => {
    const dir = await createTempDir("mt-peer-");
    const file = join(dir, "session.jsonl");
    await writeFile(file, "");
    const peer = (value: string) =>
      row(
        "user",
        "peer-1",
        "Another Claude session sent a message:\n" +
          value +
          "\n\nThis came from another Claude session — test",
        { isMeta: true, turnOrigin: "peer", origin: { kind: "peer" } },
      );
    const onRecord = vi.fn(async (_entry: unknown) => {});
    const input = { file, sessionId, text, signal: new AbortController().signal, onRecord };
    await expect(
      followDesktopTurn({
        ...input,
        deliver: () => appendFile(file, peer(text + " extra")),
      }),
    ).rejects.toThrow("重复发送");
    expect(onRecord).not.toHaveBeenCalled();
    await followDesktopTurn({
      ...input,
      deliver: () =>
        appendFile(
          file,
          row("user", "hidden", text, { isMeta: true }) +
            peer(text) +
            row("assistant", "answer", "ok"),
        ),
    });
    expect(onRecord).toHaveBeenCalledTimes(2);
    expect(onRecord.mock.calls[0]?.[0]).toMatchObject({
      uuid: "peer-1",
      message: { content: text },
    });
  });

  test("never retries if another prompt wins or delivery is ambiguous", async () => {
    const dir = await createTempDir("mt-desktop-");
    const file = join(dir, "session.jsonl");
    await writeFile(file, "");
    const onRecord = vi.fn(async () => {});
    const deliver = vi.fn(() => appendFile(file, row("user", "other", "different")));
    const input = {
      file,
      sessionId,
      text,
      signal: new AbortController().signal,
      deliver,
      onRecord,
    };
    await expect(followDesktopTurn(input)).rejects.toThrow("重复发送");
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(onRecord).not.toHaveBeenCalled();
    const controller = new AbortController();
    controller.abort();
    await expect(followDesktopTurn({ ...input, signal: controller.signal })).rejects.toThrow();
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  test("a replay restores only confirmed mobile echoes in the same native conversation", async ({
    onTestFinished,
  }) => {
    const dir = await createTempDir("mt-receipts-");
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    vi.stubEnv("PASEO_HOME", dir);
    vi.stubEnv("MOODYTIGER_HISTORY_SYNC", "1");
    const entry = {
      sessionId,
      uuid: "peer-id",
      type: "user",
      turnOrigin: "peer",
      isMeta: true,
      origin: { kind: "peer" },
      message: {
        content:
          "Another Claude session sent a message:\n" +
          text +
          "\n\nThis came from another Claude session — test",
      },
    };
    expect(await replayDesktopPrompt(entry)).toBe(entry);
    await expect(rememberPeerDelivery(entry, "other")).rejects.toThrow();
    await rememberPeerDelivery(entry, text);
    expect(await replayDesktopPrompt(entry)).toMatchObject({
      isMeta: false,
      message: { content: text },
    });
    for (const changed of [
      { sessionId: "different" },
      { uuid: "new" },
      { message: { content: entry.message.content.replace(text, "other") } },
      { origin: { kind: "other" } },
    ]) {
      const unrelated = { ...entry, ...changed };
      expect(await replayDesktopPrompt(unrelated)).toBe(unrelated);
    }
  });

  test("only a newly opened mobile viewer stays SDK-owned until Desktop receives its first prompt", () => {
    const viewers = new MobileViewers();
    const inbox = { pid: 1, ino: 2, dev: 3, path: "private", unstarted: true };
    expect(viewers.owns(sessionId, inbox)).toBe(false);
    viewers.opened(sessionId, inbox);
    expect(viewers.owns(sessionId, inbox)).toBe(true);
    expect(viewers.owns("another", inbox)).toBe(false);
    expect(viewers.owns(sessionId, { ...inbox, unstarted: false })).toBe(false);
    expect(viewers.owns(sessionId, inbox)).toBe(false);
    viewers.opened(sessionId, inbox);
    expect(viewers.owns(sessionId, { ...inbox, ino: 4 })).toBe(false);
  });

  test("a mobile viewer survives a host restart only until the socket or desktop ownership changes", async ({
    onTestFinished,
  }) => {
    const dir = await createTempDir("mt-viewers-");
    vi.stubEnv("PASEO_HOME", dir);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const viewer = { pid: 7, path: "private", ino: 3, dev: 4, unstarted: true };
    await rememberViewer(sessionId, viewer);
    expect(await ownsViewer(sessionId, viewer, new MobileViewers())).toBe(true);
    expect(await ownsViewer(sessionId, { ...viewer, ino: 4 }, new MobileViewers())).toBe(false);
    expect(await ownsViewer(sessionId, viewer, new MobileViewers())).toBe(false);
    await rememberViewer(sessionId, viewer);
    expect(await ownsViewer(sessionId, { ...viewer, unstarted: false })).toBe(false);
    expect(await ownsViewer(sessionId, viewer, new MobileViewers())).toBe(false);
  });

  test("a cold desktop opens the exact UUID once, an active one needs no launch", async () => {
    const signal = new AbortController().signal;
    const target = { path: "private", pid: 12, ino: 34, dev: 56 };
    const lookup = vi
      .fn(async () => target as typeof target | undefined)
      .mockResolvedValueOnce(undefined);
    const launch = vi.fn(async () => true);
    const input = { sessionId, cwd: "/example", lookup, launch, signal };
    expect(await waitForInbox(input)).toBe(target);
    expect(await waitForInbox(input)).toBe(target);
    expect(launch).toHaveBeenCalledExactlyOnceWith(sessionId, "/example", signal);
    await expect(waitForInbox({ ...input, sessionId: "--help" })).rejects.toThrow();
    await expect(waitForInbox({ ...input, signal: AbortSignal.abort() })).rejects.toThrow();
    expect(launch).toHaveBeenCalledTimes(1);
  });

  test("waits for a newly launched desktop socket without relaunching or claiming an existing window", async () => {
    const target = { path: "private", pid: 12, ino: 34, dev: 56 };
    const starting = Object.assign(new Error("socket not created yet"), { code: "ENOENT" });
    const lookup = vi
      .fn(async () => target as typeof target | undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(starting);
    const launch = vi.fn(async () => true);
    const onOpened = vi.fn();
    const input = {
      sessionId,
      cwd: "/example",
      lookup,
      launch,
      onOpened,
      signal: AbortSignal.timeout(4000),
    };
    expect(await waitForInbox(input)).toBe(target);
    expect(launch).toHaveBeenCalledTimes(1);
    expect(onOpened).toHaveBeenCalledExactlyOnceWith(target);
    lookup.mockRejectedValueOnce(starting);
    await expect(waitForInbox(input)).rejects.toBe(starting);
    expect(launch).toHaveBeenCalledTimes(1);
    lookup.mockResolvedValueOnce(undefined).mockRejectedValueOnce(starting);
    launch.mockResolvedValueOnce(false);
    await expect(waitForInbox(input)).rejects.toBe(starting);
    expect(onOpened).toHaveBeenCalledTimes(1);
  });

  test("does not direct a message to another session, a busy writer or an arbitrary socket", async () => {
    const dir = await createTempDir("mt-inbox-");
    const registry = join(dir, "sessions");
    await mkdir(registry);
    const register = (status: string, pid = process.pid) =>
      writeFile(
        join(registry, process.pid + ".json"),
        JSON.stringify({
          entrypoint: "claude-desktop",
          sessionId,
          pid,
          status,
          messagingSocketPath: join(dir, "other.sock"),
          peerProtocol: 1,
        }),
      );
    await register("busy");
    expect(await findInbox(dir, remote)).toBeUndefined();
    await expect(findInbox(dir, sessionId)).rejects.toThrow("等待");
    await register("idle", process.ppid);
    await expect(findInbox(dir, sessionId)).rejects.toThrow("等待");
    await register("idle");
    await expect(findInbox(dir, sessionId)).rejects.toThrow("未就绪");
    await expect(privateInbox("/tmp/cc-socks/1.sock", 2)).rejects.toThrow();
  });

  test("routes only by explicit host binding and verifies the CLI receipt against that destination", async ({
    onTestFinished,
  }) => {
    const dir = await createTempDir("mt-desktop-");
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    vi.stubEnv("MOODYTIGER_HISTORY_SYNC", "1");
    vi.stubEnv("PASEO_HOME", dir);
    const config = join(dir, "claude-desktop-links.json");
    expect(await desktopLink(sessionId)).toBeUndefined();
    await writeFile(config, JSON.stringify({ [sessionId]: remote }));
    expect(await desktopLink(sessionId)).toBe(remote);
    expect(await desktopLink("another")).toBeUndefined();
    expect(() => desktopText("/reset")).toThrow();
    expect(() => desktopText([{ type: "image", mimeType: "image/jpeg", data: "" }])).toThrow();
    expect(desktopText([{ type: "text", text }])).toBe(text);
    if (process.platform === "win32") return;
    const binary = join(dir, "mock-cli");
    await writeFile(
      binary,
      `#!/usr/bin/env node
const fs=require("node:fs");
const args=process.argv.slice(2);
if(JSON.stringify(args)!==JSON.stringify(["-p","--cloud","${remote}","--output-format","json"]))process.exit(2);
const ok=fs.readFileSync(0,"utf8")==="${text}";
console.log(JSON.stringify({ok:true,session_id:ok?args[2]:"session_different123456"}));
`,
      { mode: 0o700 },
    );
    const input = { binary, text, remote, signal: new AbortController().signal };
    await queueDesktopMessage(input);
    await expect(queueDesktopMessage({ ...input, text: "wrong receipt" })).rejects.toThrow(
      "未确认",
    );
    await expect(
      queueDesktopMessage({ ...input, remote: "create a new session" }),
    ).rejects.toThrow();
  });
  test.skipIf(process.platform === "win32")(
    "uses the desktop transcript for a linked provider turn without starting the SDK",
    async ({ onTestFinished }) => {
      const dir = await createTempDir("mt-bridge-");
      onTestFinished(() => {
        vi.unstubAllEnvs();
      });
      vi.stubEnv("MOODYTIGER_HISTORY_SYNC", "1");
      vi.stubEnv("PASEO_HOME", dir);
      vi.stubEnv("CLAUDE_CONFIG_DIR", dir);
      await writeFile(
        join(dir, "claude-desktop-links.json"),
        JSON.stringify({ [sessionId]: remote }),
      );
      const registry = join(dir, "sessions");
      await mkdir(registry);
      const register = (status: string, entrypoint = "claude-desktop", pid = process.pid) =>
        writeFile(
          join(registry, pid + ".json"),
          JSON.stringify({
            entrypoint,
            status,
            pid,
            sessionId,
          }),
        );
      const project = claudeProjectDirSync(dir, { configDir: dir });
      await mkdir(project, { recursive: true });
      const transcript = join(project, sessionId + ".jsonl");
      await writeFile(transcript, "");
      const binary = join(dir, "test-claude");
      await writeFile(
        binary,
        `#!/usr/bin/env node
const fs=require("node:fs");
if (fs.readFileSync(0,"utf8")!==${JSON.stringify(text)}) process.exit(1);
fs.appendFileSync(${JSON.stringify(transcript)},${JSON.stringify(row("user", "desktop-1", [handoffHeader, { type: "text", text }], { turnOrigin: "human" }) + row("assistant", "desktop-2", [{ type: "text", text: "原窗口收到" }]))});
console.log(JSON.stringify({ok:true,session_id:"${remote}"}));`,
        { mode: 0o700 },
      );
      const queryFactory = vi.fn(() => {
        throw new Error("unexpected second writer");
      });
      const client = new ClaudeAgentClient({
        logger: pino({ level: "silent" }),
        queryFactory,
        resolveBinary: async () => binary,
        resolveVersion: async () => "2.1.355",
      });
      const session = await client.resumeSession({ provider: "claude", sessionId }, { cwd: dir });
      try {
        await expect(session.startTurn(text)).rejects.toThrow("打开对应会话");
        await register("busy");
        await expect(session.startTurn(text)).rejects.toThrow("等待当前任务完成");
        await register("idle", "sdk-cli");
        await expect(session.startTurn(text)).rejects.toThrow("打开对应会话");
        await register("idle");
        for (const [status, entrypoint] of [
          ["idle", "claude-desktop"],
          ["idle", "cli"],
          ["busy", "sdk-cli"],
          ["unknown", "sdk-cli"],
        ] as const) {
          await register(status, entrypoint, process.ppid);
          await expect(session.startTurn(text)).rejects.toThrow("等待当前任务完成");
        }
        await register("idle", "sdk-cli", process.ppid);
        const events = await collectSessionTurnEvents(session, text, {
          clientMessageId: "phone-1",
        });
        expect(events.map((e) => e.type)).toEqual([
          "turn_started",
          "timeline",
          "timeline",
          "turn_completed",
        ]);
        expect(events[1]).toMatchObject({
          item: { type: "user_message", text, clientMessageId: "phone-1", messageId: "desktop-1" },
        });
        expect(events[2]).toMatchObject({
          item: { type: "assistant_message", text: "原窗口收到", messageId: "desktop-2" },
        });
        expect(queryFactory).not.toHaveBeenCalled();
      } finally {
        await session.close();
      }
    },
  );
});
