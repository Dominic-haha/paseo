import { open, stat } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { appendedClaudeRecords } from "./transcript-history.js";
import type { ClaudeReplayEntry } from "./subagents/replay-source.js";

interface DesktopTurn {
  file: string;
  sessionId: string;
  text: string;
  signal: AbortSignal;
  deliver: () => Promise<void>;
  onRecord: (record: ClaudeReplayEntry) => Promise<void>;
}

function userText(entry: ClaudeReplayEntry): string | null {
  if (entry.type !== "user" || entry.isMeta || entry.isCompactSummary) return null;
  const content = entry.message?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content) || !content.every((block) => block?.type === "text")) return null;
  return content.map((block) => block.text).join("");
}

const uncertain = "Claude 桌面端尚未确认这条消息，请先查看原会话，避免重复发送。";

// Claude Code can wrap --cloud delivery as a peer request. Only match the
// exact outbound text for this turn. Never rewrite the native transcript,
// expose unrelated metadata, or change Claude's permission handling.
function matchPeerPrompt(entry: ClaudeReplayEntry, expected: string): ClaudeReplayEntry | null {
  const origin = entry.origin;
  if (
    entry.type !== "user" ||
    entry.isMeta !== true ||
    entry.turnOrigin !== "peer" ||
    !origin ||
    typeof origin !== "object" ||
    !("kind" in origin) ||
    origin.kind !== "peer"
  ) {
    return null;
  }
  const body = entry.message?.content;
  const prefix = "Another Claude session sent a message:\n";
  const suffix = "\n\nThis came from another Claude session";
  if (typeof body !== "string" || !body.startsWith(prefix)) throw new Error(uncertain);
  const end = body.lastIndexOf(suffix);
  if (end < prefix.length || body.slice(prefix.length, end).trim() !== expected.trim()) {
    throw new Error(uncertain);
  }
  return { ...entry, isMeta: false, message: { ...entry.message, content: expected } };
}

// A successful enqueue alone cannot prove which desktop thread processed a turn.
// Require a new matching prompt in the original transcript before publishing its reply.
class DesktopReply {
  private readonly seen = new Set<string>();
  private accepted = false;
  private settledAt = 0;
  private readonly started = Date.now();

  constructor(private readonly turn: DesktopTurn) {}

  async receive(record: ClaudeReplayEntry): Promise<boolean> {
    this.turn.signal.throwIfAborted();
    if (record.sessionId !== this.turn.sessionId || record.isSidechain) return false;
    const entry = record.isMeta ? matchPeerPrompt(record, this.turn.text) : record;
    if (!entry) return false;
    if (typeof entry.uuid === "string") {
      if (this.seen.has(entry.uuid)) return false;
      this.seen.add(entry.uuid);
    }
    const text = userText(entry);
    if (!this.accepted) {
      if (text === null) return false;
      if (text.trim() !== this.turn.text.trim()) throw new Error(uncertain);
      this.accepted = true;
    } else if (text !== null) {
      if (this.settledAt) return true;
      throw new Error("Claude 桌面端出现另一条消息，已停止跟踪本轮回复。");
    }
    await this.turn.onRecord(entry);
    if (entry.type !== "assistant") return false;
    // Claude can split a single end_turn into several transcript rows.
    if (entry.message?.stop_reason === "end_turn") this.settledAt = Date.now();
    if (entry.message?.stop_reason === "max_tokens") throw new Error("Claude 回复达到长度限制。");
    return false;
  }

  complete() {
    const elapsed = Date.now() - this.started;
    if (!this.accepted && elapsed >= 45_000) throw new Error(uncertain);
    if (elapsed > 60 * 60_000) throw new Error("请在 Claude 桌面端查看任务进度。");
    return this.settledAt > 0 && Date.now() - this.settledAt >= 650;
  }
}

export async function followDesktopTurn(turn: DesktopTurn): Promise<void> {
  const fd = await open(turn.file, "r");
  try {
    const initial = await fd.stat();
    if (!initial.isFile()) throw new Error("找不到 Claude 桌面会话记录。");
    let offset = initial.size;
    turn.signal.throwIfAborted();
    await turn.deliver();
    const reply = new DesktopReply(turn);
    while (true) {
      turn.signal.throwIfAborted();
      const current = await stat(turn.file);
      if (current.ino !== initial.ino || current.dev !== initial.dev || current.size < offset) {
        throw new Error(uncertain);
      }
      for await (const { entry, nextOffset } of appendedClaudeRecords(turn.file, fd, offset)) {
        offset = nextOffset;
        if (await reply.receive(entry)) return;
      }
      if (reply.complete()) return;
      await delay(350, undefined, { signal: turn.signal });
    }
  } finally {
    await fd.close();
  }
}
