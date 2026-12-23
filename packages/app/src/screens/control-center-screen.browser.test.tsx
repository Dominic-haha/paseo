import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AggregatedAgent, HostDirectory } from "@/hooks/use-aggregated-agents";
import { AddHostProvider } from "@/hosts/add-host";
import { i18n } from "@/i18n/i18next";
import { ViewportProvider } from "@/shell-layout/viewport-provider";
import { ControlCenterScreen } from "./control-center-screen";

const openHistory = vi.fn();
vi.mock("@/hooks/use-import-session", () => ({
  useImportSession: () => ({ open: openHistory, sheet: null }),
}));

const insets = { top: 0, left: 0, right: 0, bottom: 0 };
const host: HostDirectory = {
  serverId: "office",
  label: "Studio",
  connectionStatus: "online",
  agentDirectoryStatus: "ready",
};
const agent: AggregatedAgent = {
  serverId: "office",
  serverLabel: "Studio",
  id: "abc",
  status: "running",
  provider: "codex",
  turn: { phase: "open", turnId: "turn", startedAt: new Date(0), cancellationRequestId: null },
  createdAt: new Date(0),
  lastActivityAt: new Date(0),
  labels: {},
  cwd: "/workspace/app",
  title: "Review",
};
const refresh = vi.fn();

function screen(hosts: HostDirectory[], agents: AggregatedAgent[]) {
  return (
    <I18nextProvider i18n={i18n}>
      <SafeAreaInsetsContext.Provider value={insets}>
        <ViewportProvider>
          <AddHostProvider>
            <ControlCenterScreen
              directories={hosts}
              agents={agents}
              isLoading={false}
              refreshAll={refresh}
            />
          </AddHostProvider>
        </ViewportProvider>
      </SafeAreaInsetsContext.Provider>
    </I18nextProvider>
  );
}

afterEach(cleanup);

describe("control center screen", () => {
  it("offers pairing before the first host and distinguishes an empty online directory", () => {
    const { getByText, queryByTestId, rerender } = render(screen([], []));
    expect(getByText(i18n.t("controlCenter.noHosts"))).toBeTruthy();
    expect(getByText(i18n.t("settings.addHost"))).toBeTruthy();
    expect(queryByTestId("control-filter-all")).toBeNull();
    rerender(screen([host], []));
    expect(getByText(i18n.t("controlCenter.noAgents"))).toBeTruthy();
    expect(getByText(i18n.t("common.connectionStatus.online"))).toBeTruthy();
  });

  it("retains the query and active filter when the host panel folds into the list", async () => {
    const agents = [agent, { ...agent, id: "other", pendingPermissionCount: 1 }];
    const { container, getByTestId, queryByTestId, getByPlaceholderText } = render(
      screen([host], agents),
    );
    container.style.cssText = "display:flex;width:1100px;height:720px";
    await waitFor(() => expect(queryByTestId("control-host-panel")).toBeTruthy());
    const search = getByPlaceholderText(i18n.t("controlCenter.search"));
    fireEvent.change(search, { target: { value: "codex" } });
    fireEvent.click(getByTestId("control-filter-needs_input"));
    expect(queryByTestId("control-agent-office-abc")).toBeNull();
    expect(getByTestId("control-agent-office-other").textContent).toContain(
      i18n.t("sidebar.statusBucket.needsInput"),
    );
    container.style.width = "420px";
    await waitFor(() => expect(queryByTestId("control-host-panel")).toBeNull());
    expect(getByPlaceholderText(i18n.t("controlCenter.search"))).toHaveProperty("value", "codex");
    expect(queryByTestId("control-agent-office-abc")).toBeNull();
    expect(
      getByTestId("control-agent-office-other").getBoundingClientRect().width,
    ).toBeLessThanOrEqual(420);
  });

  it("shows only the selected host and restores both live directories after reconnect", () => {
    const laptop: HostDirectory = {
      ...host,
      serverId: "home",
      label: "Laptop",
      connectionStatus: "offline",
    };
    const agents = [
      agent,
      { ...agent, serverId: "home", serverLabel: "Laptop", title: "Fix tests" },
    ];
    const { getByText, queryByTestId, getByTestId, rerender } = render(
      screen([host, laptop], agents),
    );
    expect(queryByTestId("control-agent-home-abc")).toBeNull();
    fireEvent.click(getByTestId("control-host-home"));
    expect(getByText(i18n.t("controlCenter.offline"))).toBeTruthy();
    expect(queryByTestId("control-agent-office-abc")).toBeNull();
    rerender(screen([host, { ...laptop, connectionStatus: "online" }], agents));
    expect(getByTestId("control-agent-home-abc").textContent).toContain("Fix tests");
    expect(queryByTestId("control-agent-office-abc")).toBeNull();
    fireEvent.click(getByTestId("control-host-home"));
    expect(getByTestId("control-agent-office-abc").textContent).toContain("Review");
    expect(getByTestId("control-agent-home-abc").textContent).toContain("Fix tests");
  });

  it("replaces cached work with the sync error and lets the user retry", () => {
    const { getByText, rerender, queryByTestId } = render(screen([host], [agent]));
    rerender(screen([{ ...host, agentDirectoryStatus: "error_after_ready" }], [agent]));
    expect(queryByTestId("control-agent-office-abc")).toBeNull();
    fireEvent.click(getByText(i18n.t("schedules.retry")));
    expect(refresh).toHaveBeenCalledOnce();
    rerender(screen([host], [agent]));
    expect(queryByTestId("control-agent-office-abc")).toBeTruthy();
  });
});

// Isolate the pane host from transport. The uncontrolled field loses its value on remount.
vi.mock("@/agent-embed", () => ({
  AgentEmbed: ({ serverId, agentId }: { serverId: string; agentId: string }) => (
    <input data-testid={`draft-${serverId}-${agentId}`} />
  ),
}));

describe("split sessions", () => {
  it("keeps both drafts through resize, zoom, tabs and a host reconnect", async () => {
    const home = { ...host, serverId: "home", label: "Laptop" };
    const agents = [agent, { ...agent, serverId: "home", serverLabel: "Laptop" }];
    const view = render(screen([host, home], agents));
    const { container, getByTestId, findByTestId, queryByTestId, rerender } = view;
    container.style.cssText = "display:flex;width:1280px;height:800px";
    const click = (id: string) => fireEvent.click(getByTestId("control-" + id));
    await findByTestId("control-host-panel");
    click("import");
    expect(openHistory).toHaveBeenCalledOnce();
    click("pin-office-abc");
    click("pin-home-abc");
    click("toggle-hosts");
    const a = await findByTestId("draft-office-abc");
    const b = await findByTestId("draft-home-abc");
    fireEvent.change(a, { target: { value: "first" } });
    fireEvent.change(b, { target: { value: "second" } });
    const width = (id: string) =>
      getByTestId("control-pane-" + id + "-abc").getBoundingClientRect().width;
    await waitFor(() => expect(width("office")).toBeGreaterThan(340));
    click("overview");
    await waitFor(() => expect(width("office")).toBe(0));
    click("overview");
    await waitFor(() => expect(width("office")).toBeGreaterThan(340));
    click("resize");
    await waitFor(() => expect(width("office")).toBeGreaterThan(width("home")));
    click("expand-office-abc");
    await waitFor(() => expect(width("home")).toBe(0));
    click("expand-office-abc");
    container.style.width = "460px";
    await findByTestId("control-tabs");
    click("tab-1");
    await waitFor(() => expect(width("office")).toBe(0));
    click("choose");
    expect(queryByTestId("control-pin-office-abc")).toBeTruthy();
    click("pin-office-abc");
    rerender(screen([host, { ...home, connectionStatus: "offline" }], agents));
    container.style.width = "1280px";
    await waitFor(() => expect(queryByTestId("control-tabs")).toBeNull());
    expect(b.getBoundingClientRect().width).toBe(0);
    rerender(screen([host, home], agents));
    await waitFor(() => expect(b.getBoundingClientRect().width).toBeGreaterThan(0));
    expect(getByTestId("draft-office-abc")).toHaveProperty("value", "first");
    expect(getByTestId("draft-home-abc")).toHaveProperty("value", "second");
    click("close-office-abc");
    expect(queryByTestId("draft-office-abc")).toBeNull();
    expect(getByTestId("draft-home-abc")).toBe(b);
    click("close-home-abc");
    expect(queryByTestId("control-split")).toBeNull();
  });
});

it("folds a provider independently and reopens the matching task for a search", () => {
  const other = { ...agent, id: "other", provider: "claude", title: "Prepare report" };
  const { getByTestId, queryByTestId, getByPlaceholderText } = render(
    screen([host], [agent, other]),
  );
  const codex = getByTestId("task-group-codex");
  expect(codex.textContent).toContain("Codex");
  expect(getByTestId("task-group-claude").textContent).toContain("Claude Code");
  expect(getByTestId("new-chat-claude")).toBeTruthy();
  fireEvent.click(codex);
  expect(getByTestId("new-chat-codex")).toBeTruthy();
  expect(queryByTestId("control-agent-office-abc")).toBeNull();
  expect(getByTestId("control-agent-office-other")).toBeTruthy();
  const field = getByPlaceholderText(i18n.t("controlCenter.search"));
  fireEvent.change(field, { target: { value: "Review" } });
  expect(getByTestId("control-agent-office-abc")).toBeTruthy();
  expect(queryByTestId("task-group-claude")).toBeNull();
  fireEvent.change(field, { target: { value: "" } });
  expect(queryByTestId("control-agent-office-abc")).toBeNull();
  fireEvent.click(getByTestId("task-group-codex"));
  expect(getByTestId("control-agent-office-abc")).toBeTruthy();
});

it("shows recent chats, expands all and searches beyond the preview", () => {
  const chats = Array.from({ length: 8 }, (_, index) =>
    Object.assign({}, agent, { id: "row" + index, title: "Title " + index }),
  );
  const { getByTestId, queryByTestId, getByPlaceholderText } = render(screen([host], chats));
  expect(getByTestId("task-group-codex").textContent).toContain("8");
  expect(queryByTestId("control-agent-office-row7")).toBeNull();
  fireEvent.click(getByTestId("show-chats-codex"));
  expect(getByTestId("control-agent-office-row7")).toBeTruthy();
  fireEvent.click(getByTestId("show-chats-codex"));
  fireEvent.change(getByPlaceholderText(i18n.t("controlCenter.search")), {
    target: { value: "Title 7" },
  });
  expect(getByTestId("control-agent-office-row7")).toBeTruthy();
});
