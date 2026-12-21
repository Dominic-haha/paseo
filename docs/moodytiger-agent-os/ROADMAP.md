# MoodyTiger Agent OS — Development Tracker

Last updated: 2026-12-21

## Goal

Turn the Paseo fork into a reliable remote command center for managing multiple local AI agents from an Android tablet on a different network, while retaining Paseo's existing daemon, agent lifecycle, pairing, relay security, and session synchronization.

## Workstream status

| Workstream | Status | Notes |
|---|---|---|
| Repository access and isolated branch | Done | Fork: `Dominic-haha/paseo`; branch: `moodytiger-agent-os` |
| First Command Center screen | In progress | Live aggregated agent/host data, status filters, metrics, responsive card grid |
| Route and navigation entry | In progress | Route registered; desktop sidebar shortcut added |
| Tablet landscape experience | Planned | Need test on real Android tablet and tune breakpoint/layout |
| Multi-agent split workspace | Planned | Reuse existing pane/window layout system; do not invent a parallel session model |
| Global task composer | Planned | Must use existing submission and permission flows |
| Remote approvals | Existing capability to audit | Reuse host confirmation and plugin execution approval flows |
| Cross-network transport | Existing capability to audit | Reuse encrypted Relay / SSH / direct connection pairing |
| Desktop workstation UI | Planned | Shared app surface plus Electron-specific shell |
| Automated checks | In progress | Dedicated GitHub Actions workflow added for this branch |
| Android APK / Desktop installers | Not started | Requires successful CI and platform signing/build environment |

## Implemented commits

- Added `packages/app/src/app/control-center.tsx` with live agent aggregation, host count, status filters, refresh, and agent deep-link navigation.
- Registered `control-center` in the protected root navigation stack.
- Added a Command Center entry to the desktop sidebar top actions (also available on wide tablet layouts).
- Corrected a React Native font-weight token to a supported value.

## Architecture decisions

1. Keep agent processes on their host machines; tablet is a remote client.
2. Keep Daemon as the source of truth for agent lifecycle and timeline state.
3. Reuse Paseo's HostRuntime, device pairing, Relay and existing approval surfaces.
4. Avoid opening daemon ports directly to the public internet.
5. Build UI on the existing Expo/React Native shared app so Desktop and Android do not fork business logic.
6. Treat multi-agent split view as a presentation/layout feature over existing sessions, not a new agent runtime.

## Validation still required

- Run app typecheck and lint on the branch.
- Exercise the new route with zero hosts, offline hosts, empty agent directory, and mixed agent states.
- Test touch targets and landscape layout on a physical Android tablet.
- Test agent navigation and remote pairing over a non-LAN network.
- Build a signed/unsigned APK and desktop package in CI; verify artifact installation.

## Current limitation

GitHub file operations are available, but this session does not have a shell connected to the user's local machine or an Android device. GitHub Actions is therefore the execution path for repository-level checks; device installation and physical network validation will require the user's device/environment.
