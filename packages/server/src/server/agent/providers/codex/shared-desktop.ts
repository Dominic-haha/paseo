import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { once } from "node:events";
import { WebSocket } from "ws";
import { z } from "zod";

async function privateEndpoint(home: string) {
  if (process.platform !== "darwin" || !process.getuid || !path.isAbsolute(home)) return;
  const dir = path.join(home, "mt-relay");
  const file = path.join(dir, "desktop.sock");
  const uid = process.getuid();
  const parent = await lstat(dir);
  if (!parent.isDirectory() || parent.uid !== uid || (parent.mode & 0o077) !== 0) return;
  // On macOS the CLI advertises an alias into its private per-user daemon directory.
  // Connect to the verified endpoint, never follow a mutable alias at send time.
  const alias = await lstat(file);
  if (alias.uid !== uid) return;
  let endpoint = file;
  if (alias.isSymbolicLink()) {
    endpoint = await realpath(file);
    const container = path.dirname(endpoint);
    if (
      container !== `/private/tmp/codex-daemon-${uid}` ||
      !/^[a-f0-9]{64}$/.test(path.basename(endpoint))
    )
      return;
    const targetDir = await lstat(container);
    if (!targetDir.isDirectory() || targetDir.uid !== uid || (targetDir.mode & 0o077) !== 0) return;
  }
  const socket = await lstat(endpoint);
  if (!socket.isSocket() || socket.uid !== uid || (socket.mode & 0o077) !== 0) return;
  // ws+unix uses a literal path followed by a colon and the HTTP request path.
  if (/[:%?#\\\s]/.test(endpoint)) return;
  return endpoint;
}

// One short-lived client, with no subscription or access to other threads' messages.
function connection(socket: WebSocket) {
  let next = 0;
  function request(method: string, params: unknown) {
    const id = ++next;
    return new Promise<unknown>((resolve, reject) => {
      const fail = () => {
        cleanup();
        reject(new Error("Codex Desktop request unavailable"));
      };
      const timer = setTimeout(fail, method === "thread/queue/add" ? 4000 : 600);
      function cleanup() {
        clearTimeout(timer);
        socket.off("message", receive);
        socket.off("close", fail);
        socket.off("error", fail);
      }
      function receive(bytes: WebSocket.RawData) {
        try {
          const msg = JSON.parse(bytes.toString());
          if (msg.id !== id || msg.method) return;
          if (msg.error) return fail();
          cleanup();
          resolve(msg.result);
        } catch {
          fail();
        }
      }
      socket.on("message", receive);
      socket.once("close", fail);
      socket.once("error", fail);
      if (socket.readyState !== WebSocket.OPEN) return fail();
      socket.send(JSON.stringify({ method, params, id }), (e) => {
        if (e) fail();
      });
    });
  }
  return { request, close: () => socket.close() };
}

const metadata = z.object({ thread: z.object({ id: z.string(), cwd: z.string() }) });

// A second daemon sharing CODEX_HOME is not enough. Confirm the exact thread is
// loaded in the selected desktop process. Never resume it or change its settings.
export async function sharedDesktopWriter(home: string, cwd: string, threadId: string) {
  const file = await privateEndpoint(home).catch(() => undefined);
  if (!file || !z.string().uuid().safeParse(threadId)) return;
  let socket: WebSocket | undefined;
  try {
    socket = new WebSocket("ws+unix://localhost" + file + ":/rpc", {
      perMessageDeflate: false,
      handshakeTimeout: 400,
      maxPayload: 4 * 1024 * 1024,
    });
    socket.on("error", () => {
      /* Handled during setup and by the active request. */
    });
    await once(socket, "open");
    const client = connection(socket);
    const init = await client.request("initialize", {
      clientInfo: { name: "mt_relay", version: "1" },
      capabilities: { experimentalApi: true },
    });
    z.object({ codexHome: z.literal(home) }).parse(init);
    socket.send(JSON.stringify({ method: "initialized", params: {} }));
    const loaded = await client.request("thread/loaded/list", {});
    if (
      !z
        .object({ data: z.array(z.string()) })
        .parse(loaded)
        .data.includes(threadId)
    ) {
      client.close();
      return;
    }
    const { thread } = metadata.parse(
      await client.request("thread/read", { threadId, includeTurns: false }),
    );
    if (thread.id !== threadId || (await realpath(thread.cwd)) !== (await realpath(cwd))) {
      client.close();
      return;
    }
    return client;
  } catch {
    socket?.terminate();
    return;
  }
}
