// One launch only. Do not change the user's login environment, preferences or running desktop.
import AppKit
import Darwin

let desktop = URL(fileURLWithPath: "/Applications/ChatGPT.app")
let cli = desktop.appendingPathComponent("Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex")
let home = FileManager.default.homeDirectoryForCurrentUser
let codexHome = home.appendingPathComponent(".codex")
let directory = codexHome.appendingPathComponent("mt-relay")
let checking = CommandLine.arguments.dropFirst() == ["--check"]
let socket = directory.appendingPathComponent(checking ? "check-\(getpid()).sock" : "desktop.sock")
let server = Process()
let bundleID = "com.openai.codex"
let probe = CommandLine.arguments.dropFirst() == ["--status"]

func isRunning() -> Bool {
    NSRunningApplication.runningApplications(withBundleIdentifier: bundleID)
        .contains { !$0.isTerminated }
}

func stopChild() {
    if server.isRunning {
        server.terminate()
        server.waitUntilExit()
    }
}

func stop(_ message: String) -> Never {
    stopChild()
    if checking || probe || Bundle.main.bundleIdentifier == nil {
        FileHandle.standardError.write(Data((message + "\n").utf8))
    } else {
        let alert = NSAlert()
        alert.messageText = "MT Relay Connect"
        alert.informativeText = message
        NSApp.activate(ignoringOtherApps: true)
        alert.runModal()
    }
    exit(1)
}

func privateFile(_ file: URL, kind: mode_t) -> Bool {
    var info = stat()
    return lstat(file.path, &info) == 0 && info.st_uid == getuid()
        && info.st_mode & S_IFMT == kind && info.st_mode & 0o077 == 0
}

func ready() -> Bool {
    // The bundled CLI can create a symlink to a short, per-user path on Darwin.
    let target = socket.resolvingSymlinksInPath()
    if target != socket {
        let parent = target.deletingLastPathComponent()
        guard parent.path == URL(fileURLWithPath: "/tmp").resolvingSymlinksInPath().appendingPathComponent("codex-daemon-\(getuid())").path,
              privateFile(parent, kind: S_IFDIR),
              target.lastPathComponent.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil
        else { return false }
    }
    return privateFile(target, kind: S_IFSOCK)
}

let app = NSApplication.shared
if probe {
    print(isRunning() ? "desktop-running" : "desktop-stopped")
    exit(0)
}
if !checking && isRunning() {
    stop("ChatGPT 仍在运行。请等任务完成，按 ⌘Q 完全退出 ChatGPT，再打开 MT Relay Connect。")
}
guard Bundle(url: desktop)?.bundleIdentifier == bundleID,
      FileManager.default.isExecutableFile(atPath: cli.path),
      !socket.path.contains(where: { $0.isWhitespace || ":%?#\\".contains($0) })
else { stop("未找到兼容的 ChatGPT 或本机路径不受支持。请直接打开 ChatGPT。") }

umask(0o077)
if mkdir(directory.path, 0o700) != 0 && errno != EEXIST {
    stop("创建本机连接目录失败。请直接打开 ChatGPT。")
}
var existing = stat()
guard privateFile(directory, kind: S_IFDIR),
      lstat(socket.path, &existing) != 0 && errno == ENOENT
else { stop("本机连接目录不安全或已有连接。请直接打开 ChatGPT。") }
let url = "unix://" + socket.path
server.executableURL = cli
server.currentDirectoryURL = home
server.arguments = ["app-server", "--listen", url]
server.standardInput = FileHandle.nullDevice
server.standardOutput = FileHandle.nullDevice
server.standardError = FileHandle.nullDevice
do { try server.run() } catch { stop("无法启动本机 Codex 服务。") }
for _ in 0..<160 {
    if !server.isRunning || ready() { break }
    Thread.sleep(forTimeInterval: 0.05)
}
guard server.isRunning && ready() else { stop("本机 Codex 服务未就绪。请直接打开 ChatGPT。") }
if checking {
    stopChild()
    print("private-socket-ok")
    exit(0)
}
if isRunning() { stop("ChatGPT 已在运行，本次没有改动连接。") }
let config = NSWorkspace.OpenConfiguration()
config.createsNewApplicationInstance = false
config.environment = ["CODEX_APP_SERVER_WS_URL": "ws+unix://localhost" + socket.path + ":/rpc"]
NSWorkspace.shared.openApplication(at: desktop, configuration: config) { running, error in
    // Completion may run on a queue without a live run loop. Always monitor on main.
    DispatchQueue.main.async {
        guard error == nil, let running, running.bundleIdentifier == bundleID else {
            stop("无法启动 ChatGPT。请直接从应用程序目录打开。")
        }
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { timer in
            if running.isTerminated || NSRunningApplication(processIdentifier: running.processIdentifier)?.bundleIdentifier != bundleID {
                timer.invalidate()
                stopChild()
                exit(0)
            }
            if !server.isRunning {
                timer.invalidate()
                stop("本机 Codex 服务已停止。请保存工作后重新打开 ChatGPT。")
            }
        }
    }
}
app.run()
