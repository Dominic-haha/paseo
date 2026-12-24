import { groupAgentTasks } from "@/components/sidebar/agent-task-model";
import { describe, expect, it } from "vitest";
import type { AggregatedAgent, HostDirectory } from "@/hooks/use-aggregated-agents";
import {
  buildControlCenter,
  canShowControlSplit,
  pinAgent,
  emptySplit,
  closePane,
  splitRects,
} from "./control-center-model";

function host(overrides: Partial<HostDirectory> = {}): HostDirectory {
  return {
    serverId: "office",
    label: "Studio",
    connectionStatus: "online",
    agentDirectoryStatus: "ready",
    ...overrides,
  };
}

function agent(overrides: Partial<AggregatedAgent> = {}): AggregatedAgent {
  return {
    id: "a",
    serverId: "office",
    serverLabel: "Studio",
    provider: "codex",
    status: "idle",
    turn: { phase: "idle", cancellationRequestId: null },
    title: "Review",
    cwd: "/projects/Shop",
    labels: {},
    createdAt: new Date(0),
    lastActivityAt: new Date(0),
    ...overrides,
  };
}

const filters = { serverId: null, bucket: null, query: "" };

describe("control center", () => {
  it("does not count cached sessions on offline or removed hosts as live work", () => {
    const cached = agent({ status: "running" });
    const offline = buildControlCenter([host({ connectionStatus: "offline" })], [cached], filters);
    expect(offline.online).toBe(0);
    expect(offline.total).toBe(0);
    expect(offline.empty).toBe("offline");
    expect(buildControlCenter([], [cached], filters).empty).toBe("noHosts");
    expect(buildControlCenter([host()], [], filters).empty).toBe("noAgents");
  });

  it("keeps pending approvals out of running and done even with no attention flag", () => {
    const agents = [
      agent({ id: "1", status: "running", pendingPermissionCount: 2 }),
      agent({ id: "2", status: "running" }),
      agent({ id: "3", status: "error", requiresAttention: true, attentionReason: "error" }),
      agent({ id: "4", waitingOn: 1 }),
      agent({ id: "5", requiresAttention: true, attentionReason: "finished" }),
      agent({ id: "6" }),
    ];
    const model = buildControlCenter([host()], agents, { ...filters, bucket: "needs_input" });
    expect(model.counts).toEqual({
      needs_input: 1,
      failed: 1,
      attention: 1,
      running: 1,
      waiting: 1,
      done: 1,
    });
    expect(model.total).toBe(6);
    expect(model.rows.map((row) => row.agent.id)).toEqual(["1"]);
  });

  it("combines host, status and multi-word search without mixing matching agent IDs", () => {
    const hosts = [host(), host({ serverId: "home", label: "Laptop" })];
    const agents = [agent(), agent({ serverId: "home", serverLabel: "Laptop" })];
    const result = buildControlCenter(hosts, agents, {
      query: " Shop  CODEX review Lap ",
      serverId: "home",
      bucket: "done",
    });
    expect(result.rows.map((row) => row.agent.serverId)).toEqual(["home"]);
    expect(result.online).toBe(2);
    expect(
      buildControlCenter(hosts, agents, { ...filters, serverId: "office", query: "Laptop" }).empty,
    ).toBe("noMatches");
    expect(buildControlCenter(hosts, agents, { ...filters, bucket: "waiting" }).empty).toBe(
      "noMatches",
    );
  });

  it("distinguishes a failed sync from an empty directory and recovers after reconnect", () => {
    const cached = agent();
    expect(
      buildControlCenter([host({ connectionStatus: "connecting" })], [cached], filters).empty,
    ).toBe("syncing");
    expect(
      buildControlCenter([host({ agentDirectoryStatus: "error_after_ready" })], [cached], filters)
        .empty,
    ).toBe("syncError");
    expect(
      buildControlCenter([host({ agentDirectoryStatus: "initial_loading" })], [cached], filters)
        .total,
    ).toBe(0);
    expect(
      buildControlCenter([host({ agentDirectoryStatus: "revalidating" })], [cached], filters).total,
    ).toBe(1);
    expect(buildControlCenter([host()], [cached], filters).empty).toBeNull();
  });
});

describe("control center splits", () => {
  it("selects by host and agent, caps at four, and falls back to a neighbor on close", () => {
    const a = agent();
    const b = agent({ serverId: "home" });
    const pair = pinAgent(pinAgent(emptySplit, a), b);
    expect(pair.panes).toHaveLength(2);
    expect(pinAgent(pair, a).panes).toEqual(pair.panes);
    const full = pinAgent(pinAgent(pair, agent({ id: "c" })), agent({ id: "d" }));
    expect(pinAgent(full, agent({ id: "extra" }))).toBe(full);
    expect(closePane(full, full.active).active).toBe(full.panes[2].key);
    expect(closePane(pair, pair.panes[0].key).active).toBe(pair.active);
    expect(closePane(closePane(pair, pair.active), pair.panes[0].key)).toEqual(emptySplit);
  });

  it("uses two columns, a tall lead pane for three, and tabs in cramped windows", () => {
    expect(splitRects(960, 700, 2, 0.5)).toEqual([
      { left: 0, top: 0, width: 480, height: 700 },
      { left: 480, top: 0, width: 480, height: 700 },
    ]);
    expect(splitRects(1000, 700, 3, 0.6)?.map((r) => r.height)).toEqual([700, 350, 350]);
    expect(splitRects(1000, 700, 4, 0.6)?.[3]).toEqual({
      left: 600,
      top: 350,
      width: 400,
      height: 350,
    });
    expect(splitRects(720, 705, 4, 0.6)?.[3].width).toBeGreaterThanOrEqual(340);
    expect(splitRects(620, 880, 2, 0.5)).toBeNull();
    expect(splitRects(900, 400, 4, 0.5)).toBeNull();
  });
});

describe("Agent task groups", () => {
  it("groups across workspaces and hosts, preserving the order and identity of each conversation", () => {
    const data = buildControlCenter(
      [host(), host({ serverId: "home" })],
      [
        agent({ id: "a", workspaceId: "mixed" }),
        agent({ id: "b", provider: "claude", workspaceId: "mixed", pendingPermissionCount: 1 }),
        agent({ id: "a", serverId: "home", workspaceId: "elsewhere" }),
        agent({ id: "first", provider: "private-profile" }),
      ],
      filters,
    );
    const items = groupAgentTasks(data.rows, new Set(), false);
    expect(items.map((i) => (i.kind === "task" ? i.row.agent.serverId : i.kind))).toEqual([
      "group",
      "office",
      "group",
      "office",
      "home",
      "group",
      "office",
    ]);
    expect(items[0]).toMatchObject({ count: 1, needsInput: true });
    expect(items[2]).toMatchObject({ count: 2, needsInput: false });
    expect(new Set(items.map((i) => i.key)).size).toEqual(items.length);
  });
  it("reveals matches without changing saved folds or including stale results", () => {
    const rows = buildControlCenter(
      [host()],
      [
        agent({ provider: "claude" }),
        agent({ serverId: "offline", provider: "claude" }),
        agent({ provider: "opencode" }),
      ],
      { ...filters, query: "Claude Code" },
    ).rows;
    const folds = new Set(["agent-provider:claude"]);
    expect(groupAgentTasks(rows, folds, false)).toHaveLength(1);
    expect(groupAgentTasks(rows, folds, true)).toHaveLength(2);
    expect(groupAgentTasks(rows, folds, false)[0]).toMatchObject({ collapsed: true, count: 1 });
  });
});

it("keeps phone conversations single-pane in both orientations, preserving tablets and desktop", () => {
  expect(canShowControlSplit(true, 390, 844)).toBe(false);
  expect(canShowControlSplit(true, 932, 430)).toBe(false);
  expect(canShowControlSplit(true, 0, 0)).toBe(false);
  expect(canShowControlSplit(true, 1280, 800)).toBe(true);
  expect(canShowControlSplit(false, 460, 768)).toBe(true);
});
