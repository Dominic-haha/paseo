# MoodyTiger Agent OS — Development Tracker

Last updated 2026-12-23. [Product plan and release criteria](./PROJECT_PLAN.md)

## Current milestone

| Milestone               | Status                      | Evidence or remaining check                                                                                                                                                         |
| ----------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0 Engineering baseline | Reviewed                    | See the integration map and CI baseline below.                                                                                                                                      |
| M1 Command Center       | Implemented, locally tested | Open the dashboard in the wide sidebar or the compact sidebar’s More menu. Search across titles, hosts, providers, projects and paths. Select a host and status to narrow the list. |
| M2 Android tablet       | Emulator verified           | Tested landscape, portrait, independent drafts and keyboard dismissal on an Android 15 ARM64 tablet emulator. Physical tablet acceptance remains open.                              |
| M3 Remote workflow      | Pending device QA           | The same host timeline serves both clients. Check provider imports, relay, approvals and recovery on separate networks.                                                             |
| M4 Multi-agent view     | Split view implemented      | Pin up to four existing conversations. Task aggregation remains open.                                                                                                               |
| M5–M6                   | In progress                 | ARM64 previews support updates from GitHub prereleases. Desktop packaging and physical tablet QA remain open.                                                                       |

## Integration map

Paths below are relative to `packages/app/src` unless a package is named.

```text
Android / Desktop (packages/desktop)
  └─ packages/app → HostRuntime → packages/client ↔ packages/server
                       ├─ direct or SSH
                       └─ encrypted relay via packages/relay
                 packages/protocol defines shared messages and status buckets
```

| Surface          | Existing owner and handoff                                                                                                                        | Constraint                                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pair and connect | `hosts/add-host` → `runtime/host-runtime.ts` → `runtime/directory-sync`                                                                           | A registered host may be offline. A connected host can still fail to sync. Show these separately.                                                                          |
| Directory        | `stores/session-store.ts` → `hooks/use-aggregated-agents.ts` → `screens/control-center-model.ts`                                                  | The store retains cached sessions. Only connected, ready or revalidating directories contribute to live counts. Search and host selection scope the status totals.         |
| Lifecycle        | `packages/server/src/server/agent/agent-manager.ts` → `packages/protocol/src/agent-state-bucket.ts` → `utils/sidebar-agent-state.ts`              | Keep sidebar priority. Pending input wins over running. Acknowledging an error can clear the failed badge.                                                                 |
| Session          | `utils/navigate-to-agent` → workspace navigation → `timeline/viewed-timeline-sync.ts`                                                             | Use the host and agent IDs together. Opening a tab keeps the composer available on compact layouts.                                                                        |
| Send and approve | `composer/submit.ts` → `composer/actions.ts` → `sendAgentMessage`. The agent stream uses `respondToPermissionAndWait` in `agent-stream/view.tsx`. | Host confirmations and plugin execution remain separate in `hosts/host-confirmation-sheet.tsx` and `plugins/execution-approval/sheet.tsx`.                                 |
| Shared UI        | `navigation/root-stack.tsx`, `app/control-center.tsx`, `screens/control-center-screen.tsx`                                                        | Reuse the shell header, SearchField, provider icons, localized sidebar status labels and `styles/theme.ts` tokens. The wide new workspace header also opens the dashboard. |

See [routing](../expo-router.md), [lifecycle](../agent-lifecycle.md), [timeline sync](../timeline-sync.md) and [permissions](../permissions.md) before extending these paths.

## CI baseline

[Run 50955870458](https://github.com/Dominic-haha/paseo/actions/runs/50955870458) reported 149 TypeScript diagnostics. The branch job suppressed installation scripts, including the repository patches. On Node 22, applying `npm run postinstall` after `npm ci --ignore-scripts` and building app dependencies left two errors in the original screen. The optional permission count and untyped width are fixed.

Use the [branch workflow](../../.github/workflows/moodytiger-agent-os.yml) for the exact checks and [Actions](https://github.com/Dominic-haha/paseo/actions/workflows/moodytiger-agent-os.yml?query=branch%3Amoodytiger-agent-os) for the result of each revision. Local checks covered workspace types, lint, directory state, navigation, locale parity and Chromium component interactions. Component tests use fixtures and do not establish daemon or device connectivity.

## Tablet preview

The 0.22.7 sidebar opens in **Agents** by default. Tap **+** beside a provider to start a fresh draft using that provider on the host of its first matching row. The host creates one shared managed workspace on first use. Existing conversations retain their original workspace. Settings → Sidebar holds the workspace view switch. Groups preview six conversations, with a full count, expansion and search across all rows.

The command center and split view share the same provider groups and saved folds. Running tasks come first within each group, then recent activity. An amber dot marks a group waiting for input. Search reveals matches in collapsed groups and restores saved folds when cleared. Each row keeps its host and agent ID even if another host uses the same ID.

From New workspace, open Agent command center. Choose Chat history for an existing provider conversation or Split view beside a managed agent. In split view, add another conversation from the list. The dashboard button returns to the directory without closing the panes. Closing a pane leaves the host agent running.

The desktop and tablet must use the same host and agent. A provider can list recent sessions only if its adapter and local profile expose them. The dashboard refresh reads the shared timeline. Reloading an agent can interrupt a turn, so it is never part of automatic sync.

On a 2560 × 1600 emulator connected to an isolated daemon, the Codex, Claude and OpenCode test adapters received distinct messages after rotation. An independent client read each timeline and sent a second message back to the matching pane. Test adapters do not establish provider account access or external history support.

## Cross-device history

On a host with automatic history enabled, startup warms the native directory. The tablet reads all pages on connection, foreground and every 25 seconds while active. The optional catalog offset applies only to unrestricted, unfiltered discovery. Legacy and scoped listings retain their existing bounds. The host reuses a scan for 15 seconds and removes linked handles and alias duplicates. The catalog includes short titles, paths and activity dates. It omits prompt preview fields. Opening a native row links the original conversation before navigation or split pinning. Archived Codex rows require confirmation. **Chat history** remains available for manual discovery.

When both devices use Paseo, keep the same session open for live updates. To follow changes made in a provider's own client, run the development daemon with `MOODYTIGER_HISTORY_SYNC=1` in its environment. Build it with `npm run build:server` and select a separate configured home and unused loopback port for a parallel trial. Pair the tablet with that host. Use the 0.22.8 preview and a matching host for automatic discovery. Hosts without this setting retain **Sync from host** as a confirmed manual action.

An unrestricted timeline subscription watches only linked conversations, including split panes. The host checks up to 50 recent listings per enabled provider about every 12 seconds and rechecks changes after four seconds. A fresh subscription checks the native revision even if local status changed during recovery. Sending from a watched idle conversation triggers a separate check with a two-second discovery budget. The existing reconciler requires matching prompt history and publishes only compatible additions. The host defers busy sessions and preserves divergent timelines. Use the manual action for conflict diagnostics. Never copy raw transcripts, credentials or pairing offers into releases.

Finish a turn before switching devices. The tablet sends through the original provider session. When idle cleanup is enabled the host checks Codex, Copilot and Oh My Pi writers every two seconds and releases safe runtimes so a native client can resume. Pending work, approvals, child processes and provider vetoes can delay release. An independent client may need to reopen its session to display new turns. This does not mirror arbitrary open application windows, synchronize accounts or allow simultaneous writers. Providers without stable activity timestamps, session discovery or resumable history may only share the host timeline.

Android 15 ARM64 tablet emulator verification used dedicated real Codex CLI and Claude Code sessions on the Mac and the 0.22.5 preview. Each conversation retained its original provider ID across nine prompts and nine answers, including tablet-to-native handoff, automatic native replies, offline catch-up and immediate follow-up in split view. No production conversation was edited. Other provider accounts, physical tablet behavior and cross-network handoff remain open.

## Mobile preview 0.22.8

Compact layouts use one conversation at a time. Select a provider at the top of the agent list, or type to search across providers. The plus beside a provider starts a conversation. The bottom action opens Control Center in the agent view and creates a workspace in the workspace view. Wide layouts retain side-by-side conversations.

An Android 15 ARM64 emulator upgraded in place from 0.22.7. At 393 dp the provider shortcuts filtered both ways and a new Claude Code draft showed Opus 5.6. The composer stayed above the keyboard. Resizing to 320 dp preserved the draft and the Control Center shortcut remained accessible. Model discovery depends on the host Claude Code version and account. Existing conversations keep explicit choices.

Additional checks used isolated native sessions and the daemon client protocol on the host. Pi, Oh My Pi and Copilot each completed a native → client → native round trip with automatic replay. OpenCode and Mistral Vibe also replayed the native follow-up, with the following limits.

- OpenCode recorded the client turn, but the local test model repeated its earlier answer.
- Mistral Vibe needed a stop during an overlong response before resuming. Its live and recovered prompt identifiers can differ.
- Antigravity discovery and import passed. Continuation still needs quota. Muse still needs an authenticated provider.
- These checks exercise the session adapters, not installation of new providers on every host. Only installed and enabled providers with accessible history appear on a paired device. No simultaneous editing was tested.

For an isolated iPhone and iPad preview, use a dedicated build tree and [stage the artwork](../android.md#moodytiger-phone-and-tablet-previews). Set `MOODYTIGER_IOS_VERSION=0.22.9` and `APP_VARIANT=production` for prebuild and bundling. Leave `MOODYTIGER_ANDROID_VERSION` unset. Confirm local network pairing, Chinese camera and microphone prompts, keyboard dismissal, safe areas and rotation on a device.

#### Personal Team device tests

1. In the dedicated build tree, additionally export `MOODYTIGER_IOS_PERSONAL_TEAM=1` before running `npx expo prebuild --platform ios --no-install` from `packages/app`. This opt-in removes the APNs entitlement and skips remote token registration. Verify that `ios/MoodyTiger/MoodyTiger.entitlements` contains no `aps-environment`. Leave the flag unset for a developer program build with push.
2. Install Xcode with iOS platform support and CocoaPods. From `ios`, run `pod install` and open `MoodyTiger.xcworkspace`. Sign in to Xcode with the testing account and select its Personal Team for the MoodyTiger target under Signing & Capabilities with automatic signing. Keep account and device identifiers local.
3. Pair and unlock the iPhone and enable Developer Mode. From `packages/app`, run `bash scripts/install-ios-personal.sh`. It builds a self-contained Release app, checks its signature, installs it and requests launch. Set `IPHONE_UDID` only to disambiguate multiple devices. You can supply `IOS_TEAM_ID` instead of saving the team selection in Xcode.
4. Repeat step 3 when the [personal provisioning profile expires](https://developer.apple.com/help/account/basics/about-your-developer-account/). Keep the bundle ID and team unchanged when reinstalling. A Personal Team build stays local to the registered device.

## Android preview updates

Install the first update-capable APK over the previous preview. In Settings → About, choose Check for updates, then Download. If Android asks for permission to install from this app, allow it, return and choose Install update again. The Android installer asks for confirmation. Cancelling keeps the downloaded APK available.

For maintainers, use the [Android preview release instructions](../android.md#moodytiger-tablet-previews). Keep the signing key private and backed up. Losing it prevents in-place upgrades.

## Next acceptance run

1. On a physical Android tablet, pair with the test host using the existing encrypted relay. Keep the daemon management port private. Check the online count with another registered host offline.
2. Choose a host, open a session and enter a draft. Rotate twice, resize the app and verify the selected agent and draft. Try touch, keyboard search and Enter on a single match.
3. Send a prompt. Trigger a permission request and verify acceptance and denial from the tablet against the host timeline.
4. Switch from Wi-Fi to a separate hotspot. Verify the offline host's cached work leaves the live counts. Check the restored directory, timeline and pending requests against Desktop after reconnecting.
5. Revoke the device and verify access stops. Record the OS, build revision, connection path and results before marking M2 or M3 complete.

### MT Relay 0.22.12 background delivery

A connected Android preview starts a foreground service for cross-device messages. It shares the app's existing connection and requests a directory refresh every 30 seconds while the activity is hidden. Pause it from the notification until the next foreground visit. Removing the task stops the service. Battery management, process eviction and loss of network connectivity can interrupt delivery.

The personal iOS build requests a single UIKit background task on leaving the foreground. It ends on return, at system expiration, or after 22 seconds, whichever happens first. There is no APNs entitlement in this build. After suspension the host continues recording turns. On return the client checks the connection, verifies visible chat cursors and refreshes the directory, including a follow-up refresh if an old request is still in flight.

For a live desktop view, serve the matching app web export with the host's built-in web UI on loopback. Both clients then subscribe to the same host. A separate desktop provider can retain its own session cursor across tab changes, particularly after context compaction. Never change the provider's cursor or replay an unanswered-looking prompt to force a refresh.

### Claude Desktop handoff experiment

The sync host can try routing a plain-text turn through Claude's signed-in CLI for an explicitly linked, idle Desktop session. [Remote Control](https://code.claude.com/docs/en/remote-control) publishes a local session to the Anthropic account. Anthropic documents [CLI follow-ups](https://code.claude.com/docs/en/claude-code-on-the-web) for cloud sessions. Whether an account accepts these follow-ups for a Desktop Remote Control session requires a live check. Local fixtures cover the bridge only.

Keep this disabled for business conversations until you verify the original window with an empty test conversation. On an opted-in host, `$PASEO_HOME/claude-desktop-links.json` is a private JSON object mapping each local Claude CLI session UUID to its unique remote session ID. Use only a verified pair from the same account. An incorrect binding can send text to a different conversation before the local transcript check detects it. Never commit this file. Unlinked conversations keep the ordinary SDK path.

A CLI receipt confirms queuing only. Check for the matching new prompt and the reply in the original Desktop window and on the phone. Cancellation stops observation, so check Desktop for running work. If the result is unclear, check that original conversation before sending again.

### Local desktop writers

Enable automatic history on the personal host before using either desktop adapter. Each desktop adapter is opt-in. Only enable these on a trusted personal host where paired clients may send work under the native session's model and permissions.

- `MOODYTIGER_CODEX_DESKTOP=1` allows a plain text follow-up through the native Codex queue when the default local Codex home reports an active writer for that exact thread. The writer must support `thread/queue/add` and consume its queue. MT Relay checks the receipt, then follows the client message ID through completion. Approvals and cancellation stay with the native writer. A lost receipt or a timeout can leave a message queued. Check the original conversation before retrying.
- `MOODYTIGER_CLAUDE_DESKTOP=1` on macOS lets MT Relay open a completed mobile chat with Claude's local CLI. A standby viewer may show only the first turn. The host remembers the specific viewer across host restarts using a private fingerprint in `$PASEO_HOME/claude-viewers`. While that viewer is uninitialized, mobile follow-ups continue through the SDK. When Desktop starts processing local prompts, the host uses its live inbox. A busy or unknown standby viewer does not receive speculative messages. Cross-session permissions still apply.

For acceptance, open a fresh test conversation and leave the desktop window in place. Send two distinct prompts from the phone without typing on the computer. Verify both replies on the phone, in the native thread, and visibly in the original window. Check a separate desktop follow-up on the phone without refreshing. A transcript match alone cannot confirm that the desktop window repainted.

An automatic first directory request for 200 rows can show a single page of ready providers after 650 ms when Claude and Codex have finished. Slower providers are marked as pending so the phone can retain their previous rows. Normal polling picks up the complete scan. Filtered or paged reads still use the full result.
