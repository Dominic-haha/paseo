# MT Relay Connect for macOS

An opt-in launcher for a Mac running the MT Relay host and ChatGPT desktop.
It starts the bundled Codex app-server on a private Unix socket and passes
`CODEX_APP_SERVER_WS_URL` to one desktop launch. This [experimental desktop
override](https://gist.github.com/ale-rinaldi/80f063b60177f1281e219ebd68587a4d)
can change between releases.

Run `bash scripts/mt-relay-connect/build.sh` with Xcode installed. The build
checks socket creation and installs an ad-hoc signed app in ~/Applications.
Finish active work and quit ChatGPT with Command-Q before opening MT Relay
Connect. It refuses to replace an existing desktop process. The launcher
stops its own server when that desktop process exits. To return to normal,
quit ChatGPT and reopen it directly. No login item or global variable is set.

Use the default ~/.codex home and /Applications/ChatGPT.app. The socket is
private to the current macOS user. Any process running as that user could
connect to this local service. No TCP listener or public relay is added.

For a smoke test, open a disposable Codex conversation and keep it visible.
Send a short echo from MT Relay. Check for one question and one answer in
the original window, then send a different echo from the desktop and check
that the phone updates in place. Socket creation alone does not demonstrate
that the desktop is connected. If the desktop ignores the override, or the
thread is not loaded in the shared server, the host keeps using the normal
Codex queue, which may still wait for a poll.
