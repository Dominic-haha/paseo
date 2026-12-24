import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { spawnProcess } from "../../../../utils/spawn.js";
import type { AgentPromptInput } from "../../agent-sdk-types.js";

const remoteId = z.string().regex(/^(session|cse)_[A-Za-z0-9]{12,80}$/);
const links = z.record(z.string().uuid(), remoteId);
const receipt = z.object({ ok: z.literal(true), session_id: remoteId });

// Only the host owner supplies this mapping. Never infer a destination from a
// title, a transcript, model output, a workspace setting or a client message.
export async function desktopLink(sessionId: string): Promise<string | undefined> {
  const home = process.env.PASEO_HOME;
  if (!home || process.env.MOODYTIGER_HISTORY_SYNC !== "1") return;
  try {
    const file = await readFile(join(home, "claude-desktop-links.json"), "utf8");
    const config = links.parse(JSON.parse(file));
    if (new Set(Object.values(config)).size !== Object.keys(config).length) {
      throw new Error("Duplicate destination");
    }
    if (Object.hasOwn(config, sessionId)) return config[sessionId];
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
    throw new Error("无法读取 Claude 桌面会话绑定，请检查电脑上的配置。", { cause: error });
  }
}

// A link can outlive its window. Never queue into a closed Desktop conversation
// or one already being edited by another writer.
export async function requireIdleDesktop(configDir: string, sessionId: string): Promise<void> {
  const dir = join(configDir, "sessions");
  const rows = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const matches: unknown[] = [];
  for (const file of rows) {
    if (!file.isFile() || !/^[1-9]\d{0,8}\.json$/.test(file.name)) continue;
    try {
      const data = JSON.parse(await readFile(join(dir, file.name), "utf8"));
      if (data?.sessionId !== sessionId || data.pid !== Number.parseInt(file.name, 10)) continue;
      process.kill(data.pid, 0);
      matches.push(data);
    } catch {
      // A session may close while the directory is being read.
    }
  }
  // Opening history on mobile can register an idle SDK process alongside
  // Desktop. It is neither a desktop window nor evidence that one exists.
  const idle = z
    .array(
      z.object({
        entrypoint: z.enum(["claude-desktop", "sdk-cli"]),
        status: z.literal("idle"),
      }),
    )
    .safeParse(matches);
  if (
    !idle.success ||
    idle.data.filter((row) => row.entrypoint === "claude-desktop").length !== 1
  ) {
    throw new Error("请在电脑 Claude 中打开对应会话，等待当前任务完成后再发送。");
  }
}

export function desktopText(prompt: AgentPromptInput): string {
  let text = "";
  if (typeof prompt === "string") text = prompt;
  else if (prompt.length === 1 && prompt[0]?.type === "text") text = prompt[0].text;
  if (!text.trim() || text.trimStart().startsWith("/")) {
    throw new Error("已连接 Claude 桌面端，目前仅支持发送普通文字。");
  }
  return text;
}

function confirmed(output: string, destination: string) {
  try {
    const parsed = receipt.safeParse(JSON.parse(output));
    return parsed.success && parsed.data.session_id === destination;
  } catch {
    return false;
  }
}

export async function queueDesktopMessage(input: {
  binary: string;
  remote: string;
  text: string;
  signal: AbortSignal;
}): Promise<void> {
  const destination = remoteId.parse(input.remote);
  input.signal.throwIfAborted();
  const child = spawnProcess(
    input.binary,
    ["-p", "--cloud", destination, "--output-format", "json"],
    {
      stdio: ["pipe", "pipe", "ignore"],
      shell: false,
      timeout: 25000,
      signal: input.signal,
    },
  );
  const result = await new Promise<boolean>((resolve) => {
    let output = "";
    child.once("error", () => resolve(false));
    child.stdin?.once("error", () => resolve(false));
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (output.length < 64 * 1024) output += chunk;
    });
    child.once("close", (code) => {
      resolve(code === 0 && confirmed(output, destination));
    });
    child.stdin?.end(input.text);
  });
  if (!result) throw new Error("Claude 未确认投递，请检查原窗口和远程控制连接。未自动重发。");
}
