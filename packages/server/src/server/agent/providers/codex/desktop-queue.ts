import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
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
) {
  // Use the existing writer's permissions and model. A lost receipt must
  // never cause a second submission through turn/start.
  const response = await client
    .request("thread/queue/add", {
      threadId,
      input: [{ type: "text", text }],
      clientUserMessageId,
    })
    .catch((error: unknown) => {
      throw new Error(uncertain, { cause: error });
    });
  const parsed = receipt.safeParse(response);
  if (!parsed.success || parsed.data.queuedSubmission.clientUserMessageId !== clientUserMessageId)
    throw new Error(uncertain);
}

// Another app-server can report an incomplete persisted turn as interrupted
// while Desktop is still writing it. Never attribute a nearby reply by text.
export async function followQueuedTurn(
  client: CodexThreadHistoryClient,
  threadId: string,
  clientId: string,
  signal: AbortSignal,
) {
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
      if (turn.status === "completed") return turn;
      if (turn.status === "failed" || (turn.status === "interrupted" && turn.completedAt != null))
        throw new Error("电脑端 Codex 任务已停止，请查看原会话。");
    }
    const elapsed = Date.now() - started;
    if (elapsed > (observed ? 3600000 : 60000)) throw new Error(uncertain);
    await delay(elapsed < 15000 ? 600 : 2000, undefined, { signal });
  }
}
