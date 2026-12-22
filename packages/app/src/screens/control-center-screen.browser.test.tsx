import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AggregatedAgent, HostDirectory } from "@/hooks/use-aggregated-agents";
import { AddHostProvider } from "@/hosts/add-host";
import { i18n } from "@/i18n/i18next";
import { ViewportProvider } from "@/shell-layout/viewport-provider";
import { ControlCenterScreen } from "./control-center-screen";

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
