import { watch, type FSWatcher } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { withTimeout } from "../../../../utils/promise-timeout.js";
import { sharedDesktopWriter } from "./shared-desktop.js";
import type { CodexThreadHistoryClient } from "./thread-history.js";

const receipt = z.object({
  queuedSubmission: z.object({ id: z.string().min(1), clientUserMessageId: z.string() }),
});
const page = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      completedAt: z.number().nullish(),
      items: z.array(z.object({ type: z.string() }).passthrough()),
    }),
  ),
});
const uncertain = "Codex 尚未确认这条消息，请查看电脑端原会话或队列，避免重复发送。";

export function writerConflict(threadId: string, message: string) {
  return (
    z.string().uuid().safeParse(threadId).success &&
    message.includes(`thread ${threadId} already has an active writer`)
  );
}

export async function queueDesktopTurn(
  client: CodexThreadHistoryClient,
  threadId: string,
  text: string,
  clientUserMessageId: string,
  local?: { home: string; cwd: string },
) {
  // Use the existing writer's permissions and model. A lost receipt must
  // never cause a second submission through turn/start.
  // Fall back only BEFORE submitting. The owner wakes its own queue immediately;
  // another app-server can only persist the same request for the next poll.
  const writer = local ? await sharedDesktopWriter(local.home, local.cwd, threadId) : undefined;
  let response: unknown;
  try {
    response = await (writer ?? client).request("thread/queue/add", {
      threadId,
      input: [{ type: "text", text }],
      clientUserMessageId,
    });
  } catch (error) {
    throw new Error(uncertain, { cause: error });
  } finally {
    writer?.close();
  }
  const parsed = receipt.safeParse(response);
  if (!parsed.success || parsed.data.queuedSubmission.clientUserMessageId !== clientUserMessageId)
    throw new Error(uncertain);
}

// File events are a wake-up hint only. The app-server is still the sole source of
// messages and IDs. Watch just this local rollout, never the whole sessions directory.
export async function watchDesktopRollout(
  client: CodexThreadHistoryClient,
  threadId: string,
  home: string,
  signal: AbortSignal,
) {
  const info = await withTimeout(
    client.request("thread/read", { threadId, includeTurns: false }),
    200,
    "Codex rollout lookup timed out",
  );
  const result = z
    .object({ thread: z.object({ id: z.literal(threadId), path: z.string() }) })
    .safeParse(info);
  if (!result.success || !z.string().uuid().safeParse(threadId) || signal.aborted) return;
  const file = result.data.thread.path;
  const relative = path.relative(path.join(home, "sessions"), file);
  if (
    !path.isAbsolute(file) ||
    !/^\d{4}[/\\]\d{2}[/\\]\d{2}[/\\]rollout-[^/\\]+$/.test(relative) ||
    !file.endsWith("-" + threadId + ".jsonl")
  )
    return;
  let changed = false;
  let pending: AbortController | undefined;
  const watcher: FSWatcher = watch(file, { persistent: false, signal }, () => {
    changed = true;
    pending?.abort();
  });
  watcher.on("error", () => watcher.close());
  return {
    async wait(ms: number) {
      if (!changed) {
        pending = new AbortController();
        try {
          await delay(ms, undefined, { signal: AbortSignal.any([pending.signal, signal]) });
        } catch (error) {
          if (!pending.signal.aborted) throw error;
        } finally {
          pending = undefined;
        }
      }
      signal.throwIfAborted();
      // The last message and the turn footer are often flushed separately.
      if (changed) await delay(40, undefined, { signal });
      changed = false;
    },
    close: () => watcher.close(),
  };
}

type QueueItem = z.infer<typeof page>["data"][number]["items"][number];
interface QueueOptions {
  wait?: (ms: number) => Promise<void>;
  publish?: (item: QueueItem, turnId: string) => Promise<void>;
}

// Forward only the stable, finished prefix of a running turn. Tool calls may be
// replaced as they progress, so leave them and everything after them for completion.
function canPublishEarly(item: QueueItem) {
  return (
    typeof item.id === "string" &&
    item.id.length > 0 &&
    typeof item.completedAtMs === "number" &&
    (item.type === "userMessage" ||
      (item.type === "agentMessage" && typeof item.text === "string" && !!item.text.trim()))
  );
}

async function publishQueueItems(
  turn: z.infer<typeof page>["data"][number],
  published: string[],
  publish: NonNullable<QueueOptions["publish"]>,
  signal: AbortSignal,
) {
  if (published.some((id, index) => turn.items[index]?.id !== id)) throw new Error(uncertain);
  for (const item of turn.items.slice(published.length)) {
    if (turn.status !== "completed" && !canPublishEarly(item)) break;
    signal.throwIfAborted();
    await publish(item, turn.id);
    if (typeof item.id === "string") published.push(item.id);
  }
}

// Another app-server can report an incomplete persisted turn as interrupted
// while Desktop is still writing it. Never attribute a nearby reply by text.
export async function followQueuedTurn(
  client: CodexThreadHistoryClient,
  threadId: string,
  clientId: string,
  signal: AbortSignal,
  options: QueueOptions = {},
) {
  const published: string[] = [];
  const started = Date.now();
  let observed: string | undefined;
  while (true) {
    signal.throwIfAborted();
    const { data } = page.parse(
      await client.request("thread/turns/list", {
        threadId,
        limit: 3,
        sortDirection: "desc",
        itemsView: "full",
        deferImages: true,
      }),
    );
    signal.throwIfAborted();
    const matches = data.filter((t) =>
      t.items.some((i) => i.type === "userMessage" && i.clientId === clientId),
    );
    const turn = matches[0];
    if (matches.length > 1 || (observed && observed !== turn?.id)) throw new Error(uncertain);
    if (turn) {
      observed = turn.id;
      if (turn.items.filter((i) => i.type === "userMessage").length !== 1)
        throw new Error(uncertain);
      if (options.publish) await publishQueueItems(turn, published, options.publish, signal);
      if (turn.status === "completed") return turn;
      if (turn.status === "failed" || (turn.status === "interrupted" && turn.completedAt != null))
        throw new Error("电脑端 Codex 任务已停止，请查看原会话。");
    }
    const elapsed = Date.now() - started;
    if (elapsed > (observed ? 3600000 : 60000)) throw new Error(uncertain);
    const ms = elapsed < 15000 ? 600 : 2000;
    if (options.wait) await options.wait(ms);
    else await delay(ms, undefined, { signal });
  }
}
