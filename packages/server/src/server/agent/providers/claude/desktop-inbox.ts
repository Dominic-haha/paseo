import { createHash } from "node:crypto";
import { lstat, readFile, readdir, mkdir, writeFile, unlink } from "node:fs/promises";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { spawnProcess } from "../../../../utils/spawn.js";

const busy = "请等待 Claude 当前任务完成，并确认同一对话只在一个客户端运行。";
const unavailable = "Claude 原会话尚未就绪，请检查电脑端的会话和权限提示。未自动重发。";

export function desktopInboxEnabled(configDir: string) {
  return (
    process.platform === "darwin" &&
    process.env.MOODYTIGER_HISTORY_SYNC === "1" &&
    process.env.MOODYTIGER_CLAUDE_DESKTOP === "1" &&
    configDir === join(homedir(), ".claude")
  );
}

// Treat the registry as a hint. Only use the process's own private Claude inbox,
// never a caller-provided socket, a title match or a remote session from history.
const registration = z.object({
  pid: z.number().int().positive(),
  sessionId: z.string(),
  entrypoint: z.string(),
  status: z.string(),
  messagingSocketPath: z.string().optional(),
  peerProtocol: z.number().optional(),
  promptedAt: z.number().optional(),
  spare: z.boolean().optional(),
});

export async function privateInbox(path: string, pid: number) {
  const uid = process.getuid?.();
  if (uid === undefined || !Number.isSafeInteger(pid) || pid <= 0) throw new Error(unavailable);
  const root = ["/tmp/cc-socks", "/tmp/cc-socks-" + uid].find(
    (dir) => path === join(dir, pid + ".sock"),
  );
  if (!root) throw new Error(unavailable);
  const [dir, socket] = await Promise.all([lstat(root), lstat(path)]);
  if (
    !dir.isDirectory() ||
    !socket.isSocket() ||
    dir.uid !== uid ||
    socket.uid !== uid ||
    (dir.mode & 0o077) !== 0 ||
    (socket.mode & 0o077) !== 0
  )
    throw new Error(unavailable);
  return { path, pid, ino: socket.ino, dev: socket.dev };
}

async function readRegistration(path: string, pid: number, sessionId: string) {
  let data: unknown;
  try {
    process.kill(pid, 0);
    data = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error.code === "ENOENT" || error.code === "ESRCH")
    )
      return;
    throw new Error(unavailable, { cause: error });
  }
  if (!data || typeof data !== "object" || !("sessionId" in data) || data.sessionId !== sessionId)
    return;
  return data;
}

export async function findInbox(configDir: string, sessionId: string) {
  const dir = join(configDir, "sessions");
  const files = await readdir(dir, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  let desktop: z.infer<typeof registration> | undefined;
  for (const file of files) {
    if (!file.isFile() || !/^[1-9]\d{0,8}\.json$/.test(file.name)) continue;
    const pid = Number.parseInt(file.name, 10);
    const data = await readRegistration(join(dir, file.name), pid, sessionId);
    if (!data) continue;
    const parsed = registration.safeParse(data);
    if (!parsed.success || parsed.data.pid !== pid || parsed.data.status !== "idle")
      throw new Error(busy);
    if (parsed.data.entrypoint === "sdk-cli") continue;
    if (desktop || !["cli", "claude-desktop"].includes(parsed.data.entrypoint))
      throw new Error(busy);
    desktop = parsed.data;
  }
  if (!desktop) return;
  if (!desktop.messagingSocketPath || desktop.peerProtocol !== 1) throw new Error(unavailable);
  const inbox = await privateInbox(desktop.messagingSocketPath, desktop.pid);
  const unstarted = desktop.entrypoint === "claude-desktop" && !desktop.promptedAt;
  return { ...inbox, unstarted, standby: unstarted && desktop.spare === true };
}

// --desktop accepts a session UUID only on a terminal. Give it a short-lived
// PTY with no user input. The message is never part of this command.
async function openDesktop(sessionId: string, cwd: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const child = spawnProcess(
    "/usr/bin/script",
    ["-q", "/dev/null", join(homedir(), ".local/bin/claude"), "--desktop", "--resume", sessionId],
    {
      cwd,
      signal,
      stdio: "ignore",
      shell: false,
      timeout: 10000,
    },
  );
  return new Promise<boolean>((resolve) => {
    child.once("error", () => resolve(false));
    child.once("close", (code) => resolve(code === 0));
  });
}

type Inbox = Awaited<ReturnType<typeof privateInbox>>;
// Only a viewer launched by this host after a mobile turn may leave ownership
// with that same SDK. Never infer ownership from an idle status alone.
export class MobileViewers {
  private readonly viewers = new Map<string, Inbox>();

  opened(sessionId: string, inbox: Inbox) {
    if (this.viewers.size >= 128) {
      const oldest = this.viewers.keys().next();
      if (!oldest.done) this.viewers.delete(oldest.value);
    }
    this.viewers.set(sessionId, inbox);
  }

  owns(sessionId: string, current: Inbox & { unstarted: boolean }) {
    const prior = this.viewers.get(sessionId);
    if (
      prior &&
      current.unstarted &&
      prior.pid === current.pid &&
      prior.dev === current.dev &&
      prior.ino === current.ino &&
      prior.path === current.path
    )
      return true;
    this.viewers.delete(sessionId);
    return false;
  }
}

const mobileViewers = new MobileViewers();

// A daemon restart must not turn an SDK-owned viewer into an inbound
// destination. Keep only a private proof for the exact live socket, never
// a durable permission for the session id or a path supplied by a client.
function viewerProof(sessionId: string, inbox: Inbox) {
  const home = process.env.PASEO_HOME;
  if (!home || !z.string().uuid().safeParse(sessionId).success) return;
  const dir = join(home, "claude-viewers");
  const key = createHash("sha256").update(sessionId).digest("hex");
  const value = createHash("sha256")
    .update(JSON.stringify([sessionId, inbox.pid, inbox.path, inbox.ino, inbox.dev]))
    .digest("hex");
  return { dir, path: join(dir, key), value };
}

export async function rememberViewer(sessionId: string, inbox: Inbox) {
  mobileViewers.opened(sessionId, inbox);
  const proof = viewerProof(sessionId, inbox);
  if (!proof) return;
  try {
    await mkdir(proof.dir, { recursive: true, mode: 0o700 });
    await unlink(proof.path).catch(() => {});
    await writeFile(proof.path, proof.value, { flag: "wx", mode: 0o600 });
  } catch {
    // The in-process record still works on read-only hosts.
  }
}

export async function ownsViewer(
  sessionId: string,
  current: Inbox & { unstarted: boolean },
  viewers = mobileViewers,
) {
  if (viewers.owns(sessionId, current)) return true;
  const proof = viewerProof(sessionId, current);
  if (!proof) return false;
  const stored = await readFile(proof.path, "utf8").catch(() => null);
  if (!stored) return false;
  if (!current.unstarted || stored !== proof.value) {
    await unlink(proof.path).catch(() => {});
    return false;
  }
  viewers.opened(sessionId, current);
  return true;
}

export async function waitForInbox(input: {
  sessionId: string;
  cwd: string;
  signal: AbortSignal;
  lookup: () => Promise<Inbox | undefined>;
  launch?: typeof openDesktop;
  onOpened?: (inbox: Inbox) => void | Promise<void>;
}) {
  const { sessionId, cwd, signal, lookup, launch = openDesktop } = input;
  signal.throwIfAborted();
  if (!z.string().uuid().safeParse(sessionId).success) throw new Error(unavailable);
  const active = await lookup();
  if (active) return active;
  const opened = await launch(sessionId, cwd, signal);
  const attempts = opened ? 48 : 4;
  let retries = 0;
  for (let i = 0; i < attempts; i++) {
    await delay(250, undefined, { signal });
    // Claude Desktop can register a new PID before publishing its inbox. Only
    // re-check readiness after our own successful launch. Never retry a send,
    // infer ownership from a PID, or suppress a failure on an existing window.
    let next: Inbox | undefined;
    try {
      next = await lookup();
    } catch (error) {
      signal.throwIfAborted();
      const preparing =
        error instanceof Error &&
        (error.message === unavailable ||
          error.message === busy ||
          ("code" in error && error.code === "ENOENT"));
      if (!opened || !preparing || retries >= 8 || i === attempts - 1) throw error;
      retries++;
      continue;
    }
    if (next) {
      if (opened) await input.onOpened?.(next);
      return next;
    }
  }
  throw new Error(unavailable);
}

export function openInbox(input: {
  sessionId: string;
  cwd: string;
  configDir: string;
  signal: AbortSignal;
}) {
  return waitForInbox({
    ...input,
    lookup: () => findInbox(input.configDir, input.sessionId),
    onOpened: (inbox) => rememberViewer(input.sessionId, inbox),
  });
}

export async function sendToInbox(input: {
  configDir: string;
  sessionId: string;
  cwd: string;
  signal: AbortSignal;
  text: string;
}) {
  const { signal, text } = input;
  const lookup = () => findInbox(input.configDir, input.sessionId);
  // If the active receiver vanished, do not launch or redirect this send.
  const target = await lookup();
  if (!target || target.standby) throw new Error(unavailable);
  signal.throwIfAborted();
  // A failed write or a held message is ambiguous. Never fall through to
  // another writer. Claude enforces its normal peer approval policy.
  await new Promise<void>((resolve, reject) => {
    const socket = createConnection({ path: target.path, signal });
    const fail = () => {
      socket.destroy();
      reject(new Error(unavailable));
    };
    socket.once("error", fail);
    socket.setTimeout(3000, fail);
    socket.once("connect", () => {
      void lookup().then((current) => {
        if (
          signal.aborted ||
          socket.destroyed ||
          !current ||
          current.standby ||
          current.pid !== target.pid ||
          current.ino !== target.ino ||
          current.dev !== target.dev ||
          current.path !== target.path
        )
          return fail();
        return socket.end(
          JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n",
          () => {
            socket.destroy();
            resolve();
          },
        );
      }, fail);
    });
  });
}
