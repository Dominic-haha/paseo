# MoodyTiger Agent OS — Development Tracker

Last updated 2026-12-22. [Product plan and release criteria](./PROJECT_PLAN.md)

## Current milestone

| Milestone               | Status                      | Evidence or remaining check                                                                                                                                                                        |
| ----------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0 Engineering baseline | Reviewed                    | See the integration map and CI baseline below.                                                                                                                                                     |
| M1 Command Center       | Implemented, locally tested | Open the dashboard in the wide sidebar or the compact sidebar’s More menu. Search across titles, hosts, providers, projects and paths. Select a host and status to narrow the list.                |
| M2 Android tablet       | In progress                 | The app sidebar, agent list and collapsible host panel share the available width. A component test resizes the content from 1100 to 420 points. Physical rotation and keyboard checks remain open. |
| M3 Remote workflow      | Pending device QA           | Existing pairing, workspace composer, approvals and recovery need a cross-network run.                                                                                                             |
| M4–M6                   | Planned                     | Split sessions, task aggregation, desktop integration, installers and release QA.                                                                                                                  |

## Integration map

Paths below are relative to `packages/app/src` unless a package is named.

```text
Android / Desktop (packages/desktop)
  └─ packages/app → HostRuntime → packages/client ↔ packages/server
                       ├─ direct or SSH
                       └─ encrypted relay via packages/relay
                 packages/protocol defines shared messages and status buckets
```

| Surface          | Existing owner and handoff                                                                                                                        | Constraint                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pair and connect | `hosts/add-host` → `runtime/host-runtime.ts` → `runtime/directory-sync`                                                                           | A registered host may be offline. A connected host can still fail to sync. Show these separately.                                                                           |
| Directory        | `stores/session-store.ts` → `hooks/use-aggregated-agents.ts` → `screens/control-center-model.ts`                                                  | The store retains cached sessions. Only connected, ready or revalidating directories contribute to live counts. Search and host selection scope the status totals.          |
| Lifecycle        | `packages/server/src/server/agent/agent-manager.ts` → `packages/protocol/src/agent-state-bucket.ts` → `utils/sidebar-agent-state.ts`              | Keep sidebar priority. Pending input wins over running. Acknowledging an error can clear the failed badge.                                                                  |
| Session          | `utils/navigate-to-agent` → workspace navigation → `timeline/viewed-timeline-sync.ts`                                                             | Use the host and agent IDs together. Opening a tab keeps the composer available on compact layouts.                                                                         |
| Send and approve | `composer/submit.ts` → `composer/actions.ts` → `sendAgentMessage`. The agent stream uses `respondToPermissionAndWait` in `agent-stream/view.tsx`. | Host confirmations and plugin execution remain separate in `hosts/host-confirmation-sheet.tsx` and `plugins/execution-approval/sheet.tsx`.                                  |
| Shared UI        | `navigation/root-stack.tsx`, `app/control-center.tsx`, `screens/control-center-screen.tsx`                                                        | Reuse the shell header, SearchField, provider icons, localized sidebar status labels and `styles/theme.ts` tokens. Dedicated branding and native split layouts remain open. |

See [routing](../expo-router.md), [lifecycle](../agent-lifecycle.md), [timeline sync](../timeline-sync.md) and [permissions](../permissions.md) before extending these paths.

## CI baseline

[Run 50955870458](https://github.com/Dominic-haha/paseo/actions/runs/50955870458) reported 149 TypeScript diagnostics. The branch job suppressed installation scripts, including the repository patches. On Node 22, applying `npm run postinstall` after `npm ci --ignore-scripts` and building app dependencies left two errors in the original screen. The optional permission count and untyped width are fixed.

Use the [branch workflow](../../.github/workflows/moodytiger-agent-os.yml) for the exact checks and [Actions](https://github.com/Dominic-haha/paseo/actions/workflows/moodytiger-agent-os.yml?query=branch%3Amoodytiger-agent-os) for the result of each revision. Local checks covered workspace types, lint, directory state, navigation, locale parity and Chromium component interactions. Component tests use fixtures and do not establish daemon or device connectivity.

## Next acceptance run

1. On a physical Android tablet, pair with the test host using the existing encrypted relay. Keep the daemon management port private. Check the online count with another registered host offline.
2. Choose a host, open a session and enter a draft. Rotate twice, resize the app and verify the selected agent and draft. Try touch, keyboard search and Enter on a single match.
3. Send a prompt. Trigger a permission request and verify acceptance and denial from the tablet against the host timeline.
4. Switch from Wi-Fi to a separate hotspot. Verify the offline host's cached work leaves the live counts. Check the restored directory, timeline and pending requests against Desktop after reconnecting.
5. Revoke the device and verify access stops. Record the OS, build revision, connection path and results before marking M2 or M3 complete.
