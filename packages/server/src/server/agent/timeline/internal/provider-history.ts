import type { ProjectedTimelineRow } from "../../timeline-projection.js";
import type { DeliveryReceipt, TimelineEntry, TimelinePrompt } from "./backend.js";

export type ProviderHistoryPlan =
  | { kind: "unchanged" }
  | { kind: "append"; entries: TimelineEntry[]; receipt?: DeliveryReceipt }
  | { kind: "diverged"; reason: string };

interface Prompt {
  id: string | undefined;
  text: string;
  local?: boolean;
}

interface ProviderPrompt extends Prompt {
  start: number;
  clientMessageId?: string;
}

/**
 * Sync only whole new turns. The provider's prompts must start with Paseo's acknowledged prompts
 * in order, with matching IDs and text. Live output and replay may represent the same turn
 * differently, so neither decides whether an existing turn matches.
 */
export function planProviderHistory(input: {
  rows: readonly ProjectedTimelineRow[];
  prompts: readonly TimelinePrompt[];
  provider: readonly TimelineEntry[];
  activeSegmentStartSeq?: number;
  claudeDesktop?: boolean;
  /** Only for automatic replay after verifying the same native session. */
  acpReplay?: "copilot" | "mistral-vibe";
}): ProviderHistoryPlan {
  const segmentStart = input.activeSegmentStartSeq ?? 0;
  const segmentRows =
    segmentStart > 0 ? input.rows.filter((row) => row.seqStart > segmentStart) : input.rows;
  const segmentPrompts =
    segmentStart > 0
      ? input.prompts.filter((prompt) => prompt.seqStart > segmentStart)
      : input.prompts;
  const owned = ownedPrompts(segmentRows, segmentPrompts);
  const provider = providerPrompts(input.provider);
  const mode = segmentStart === 0 ? input.acpReplay : undefined;
  const withoutIds =
    mode === "copilot" &&
    provider.length > 0 &&
    provider.every((prompt) => prompt.id === undefined && prompt.text.trim().length > 0);
  if (!withoutIds && [...owned.prompts, ...provider].some((prompt) => prompt.id === undefined)) {
    return { kind: "diverged", reason: "A prompt has no provider id" };
  }
  if (owned.prompts.length > provider.length) {
    return { kind: "diverged", reason: "The provider history is missing turns Paseo shows" };
  }
  // Adjacent prompts from one bundled batch share a provider ID across distinct `clientMessageId`s.
  if (
    provider.some(
      (prompt, index) =>
        prompt.id !== undefined &&
        index > 0 &&
        prompt.id === provider[index - 1].id &&
        prompt.clientMessageId === provider[index - 1].clientMessageId,
    )
  ) {
    return { kind: "diverged", reason: "The provider history has two prompts with one id" };
  }
  // Copilot omits prompt IDs entirely on ACP replay. Vibe assigns a new
  // native ID to live prompts on reload. Keep matching the whole prefix,
  // including order, repeated text and every previously known native ID.
  const mismatch = owned.prompts.some((prompt, index) => {
    const replay = provider[index];
    if (samePrompt(prompt, replay)) return false;
    if (prompt.text !== replay.text || !prompt.text.trim()) return true;
    if (withoutIds) return false;
    return mode !== "mistral-vibe" || !prompt.local;
  });
  if (mismatch) {
    return { kind: "diverged", reason: "The provider history has different prompts" };
  }

  const next = provider[owned.prompts.length];
  if (!next) return { kind: "unchanged" };
  if (owned.trailingUndeliveredPrompt) {
    if (input.claudeDesktop && !segmentStart) {
      const repair = recoverDesktopReply(segmentRows, input.provider, provider, next);
      if (repair) return repair;
    }
    return { kind: "diverged", reason: "A prompt the provider did not receive is last" };
  }
  return { kind: "append", entries: input.provider.slice(next.start) };
}

// A timed-out Desktop handoff can complete after the local failure was
// recorded. Only join the exact last submission to the next native turn,
// after checking the entire acknowledged prefix. Never retry or erase errors.
function recoverDesktopReply(
  rows: readonly ProjectedTimelineRow[],
  entries: readonly TimelineEntry[],
  prompts: readonly ProviderPrompt[],
  next: ProviderPrompt,
): ProviderHistoryPlan | undefined {
  const local = timedOutSubmission(rows, next.text);
  const native = entries[next.start];
  if (
    !local ||
    !next.id ||
    native.provider !== "claude" ||
    prompts.some((p) => p !== next && (p.id === next.id || p.text === next.text))
  )
    return;
  const elapsed = Date.parse(native.timestamp ?? "") - Date.parse(local.timestamp);
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > 60000) return;
  const tail = entries.slice(next.start + 1);
  const end = tail.findIndex((e) => e.item.type === "user_message");
  const turn = end < 0 ? tail : tail.slice(0, end);
  if (
    !turn.some(
      (e) => e.provider === "claude" && e.item.type === "assistant_message" && e.item.text.trim(),
    )
  )
    return;
  return {
    kind: "append",
    entries: tail,
    receipt: {
      clientMessageId: local.clientId,
      providerMessageId: next.id,
      seqStart: local.seqStart,
    },
  };
}

function timedOutSubmission(rows: readonly ProjectedTimelineRow[], text: string) {
  const local = rows.at(-2);
  const failure = rows.at(-1);
  if (
    failure?.provider !== "claude" ||
    failure.item.type !== "assistant_message" ||
    failure.item.messageId ||
    !desktopTimeouts.has(failure.item.text)
  )
    return;
  if (
    local?.provider !== "claude" ||
    local.item.type !== "user_message" ||
    local.providerMessageId ||
    local.rejected ||
    !text.trim() ||
    (local.providerPromptText ?? local.item.text) !== text
  )
    return;
  const clientId = local.item.clientMessageId;
  if (
    !clientId ||
    rows.some(
      (r) =>
        r !== local &&
        r.item.type === "user_message" &&
        (r.item.clientMessageId === clientId || (r.providerPromptText ?? r.item.text) === text),
    )
  )
    return;
  return { clientId, timestamp: local.timestamp, seqStart: local.seqStart };
}

const desktopTimeouts = new Set([
  "[System Error] Claude 桌面端尚未确认这条消息，请先查看原会话，避免重复发送。",
  "[System Error] Claude 尚未确认收取，消息可能暂存在电脑端。请查看原会话的权限提示，避免重复发送。",
]);

function ownedPrompts(
  rows: readonly ProjectedTimelineRow[],
  prompts: readonly TimelinePrompt[],
): { prompts: Prompt[]; trailingUndeliveredPrompt: boolean } {
  const promptsBySeq = new Map(prompts.map((prompt) => [prompt.seqStart, prompt]));
  const acknowledged: Prompt[] = [];
  let trailingUndeliveredPrompt = false;
  for (const row of rows) {
    if (row.item.type !== "user_message") continue;
    const prompt = promptsBySeq.get(row.seqStart);
    if (!prompt) continue;
    trailingUndeliveredPrompt = prompt.submitted && !prompt.providerMessageId;
    if (!trailingUndeliveredPrompt) {
      acknowledged.push({
        id: prompt.providerMessageId ?? prompt.messageId,
        local: prompt.submitted || !!row.item.clientMessageId,
        text: row.providerPromptText ?? row.item.text,
      });
    }
  }
  return { prompts: acknowledged, trailingUndeliveredPrompt };
}

function providerPrompts(entries: readonly TimelineEntry[]): ProviderPrompt[] {
  const prompts: ProviderPrompt[] = [];
  entries.forEach((entry, start) => {
    const { item } = entry;
    if (item.type !== "user_message") return;
    const prompt: ProviderPrompt = {
      id: entry.providerMessageId ?? item.messageId,
      text: item.text,
      start,
      clientMessageId: item.clientMessageId,
    };
    const previous = prompts.at(-1);
    // Some providers replay a prompt twice. Reusing an ID for different text (or a second
    // bundled row with its own clientMessageId) is kept distinct so validation can judge it.
    if (
      previous &&
      prompt.id !== undefined &&
      prompt.clientMessageId === previous.clientMessageId &&
      samePrompt(prompt, previous)
    ) {
      return;
    }
    prompts.push(prompt);
  });
  return prompts;
}

function samePrompt(a: Prompt, b: Prompt): boolean {
  return a.id === b.id && a.text === b.text;
}
