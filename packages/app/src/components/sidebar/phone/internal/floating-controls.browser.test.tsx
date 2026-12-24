import { Button } from "@/components/ui/button";
import { NewIcon } from "@/brand/icons";
import { AgentBar } from "../agent-bar";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { PortalProvider } from "@gorhom/portal";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, waitFor } from "@testing-library/react";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoreRegistriesProvider } from "@/core-actions/testing";
import { APP_SETTINGS_KEY, DEFAULT_CLIENT_SETTINGS } from "@/hooks/use-settings";
import { i18n } from "@/i18n/i18next";
import { type PluginSidebarNavItem, type SidebarPlace } from "@/sidebar-nav";
import { UsageSidebarRoot } from "@/usage";
import { PhoneFloatingControls } from "./floating-controls";

// App sources compile against the classic JSX runtime, which expects React on the global.
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

interface Mounted {
  root: Root;
  container: HTMLDivElement;
}

const mounted: Mounted[] = [];

afterEach(async () => {
  for (const entry of mounted.splice(0)) {
    act(() => entry.root.unmount());
    entry.container.remove();
  }
  await AsyncStorage.clear();
});

const NOOP = () => {};
const NOOP_ACTIONS = {
  closeSidebar: NOOP,
  onAddProject: NOOP,
  onSettings: NOOP,
  onAddHost: NOOP,
  onManageHosts: NOOP,
  onOpenHostSettings: NOOP,
};
const EMPTY_MORE_PLACE: SidebarPlace<PluginSidebarNavItem<"footer">> = {
  id: "more",
  title: "More",
  info: undefined,
  entries: [],
};

function mountControls(props?: { bottomSafeArea?: number; scrimOverhang?: number }) {
  const container = document.createElement("div");
  container.style.cssText = "position:relative;width:390px;height:200px";
  document.body.appendChild(container);
  const queryClient = new QueryClient();
  const root = createRoot(container);
  act(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <CoreRegistriesProvider>
            <PortalProvider>
              <UsageSidebarRoot>
                <PhoneFloatingControls
                  more={EMPTY_MORE_PLACE}
                  actions={NOOP_ACTIONS}
                  bottomSafeArea={props?.bottomSafeArea ?? 0}
                  scrimOverhang={props?.scrimOverhang}
                />
              </UsageSidebarRoot>
            </PortalProvider>
          </CoreRegistriesProvider>
        </QueryClientProvider>
      </I18nextProvider>,
    ),
  );
  mounted.push({ root, container });
  return container;
}

function queryButton(container: HTMLElement, testID: string): HTMLElement {
  const found = container.querySelector(`[data-testid="${testID}"]`);
  if (!(found instanceof HTMLElement)) {
    throw new Error(`Expected button ${testID} to render`);
  }
  return found;
}

describe("PhoneFloatingControls", () => {
  it("renders both memoized action icons and prebuilt icon elements", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    mounted.push({ root, container });
    const split = React.createElement("span", { "data-testid": "split-element" });
    act(() =>
      root.render(
        <>
          <Button leftIcon={NewIcon} accessibilityLabel="New" />
          <Button leftIcon={split} accessibilityLabel="Split" />
        </>,
      ),
    );
    expect(container.querySelector('[aria-label="New"]')).toBeTruthy();
    expect(
      container.querySelector('[aria-label="Split"] [data-testid="split-element"]'),
    ).toBeTruthy();
  });

  it("shows the pending count and switches between approval requests and all chats", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    mounted.push({ root, container });
    const select = vi.fn();
    const view = (pending: boolean, count: number) => (
      <I18nextProvider i18n={i18n}>
        <AgentBar pending={pending} count={count} onSelect={select} />
      </I18nextProvider>
    );
    act(() => root.render(view(false, 2)));
    expect(queryButton(container, "mobile-pending").textContent).toContain("2");
    fireEvent.click(queryButton(container, "mobile-pending"));
    expect(select).toHaveBeenCalledWith(true);
    act(() => root.render(view(true, 0)));
    expect(queryButton(container, "mobile-pending").textContent).toBe(
      i18n.t("controlCenter.pending"),
    );
    expect(queryButton(container, "mobile-pending").getAttribute("aria-selected")).toBe("true");
    fireEvent.click(queryButton(container, "mobile-chats"));
    expect(select).toHaveBeenLastCalledWith(false);
    expect(container.querySelector('[data-testid="sidebar-mobile-control-center"]')).toBeNull();
    expect(container.textContent).not.toContain(i18n.t("controlCenter.split"));
  });
  it("offers the control center in the default agent view", () => {
    const container = mountControls();
    expect(queryButton(container, "sidebar-mobile-control-center").getAttribute("aria-label")).toBe(
      i18n.t("controlCenter.title"),
    );
  });

  it("omits Usage from MoreSheet when Usage in sidebar is enabled", async () => {
    const container = mountControls();
    fireEvent.click(queryButton(container, "sidebar-more"));
    await waitFor(() => {
      expect(document.querySelector('[data-testid="sidebar-more-archived"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-testid="sidebar-usage"]')).toBeNull();
    expect(document.querySelector('[data-testid="sidebar-usage-icon"]')).toBeNull();
    const sheet = document.querySelector(
      '[data-testid="sidebar-more-sheet-content"], [data-testid="sidebar-more-sheet"]',
    )!;
    const menuItems = Array.from(sheet.querySelectorAll('[role="menuitem"]')).map((node) =>
      node.textContent?.trim(),
    );
    expect(menuItems).toEqual([
      "Archived",
      i18n.t("controlCenter.title"),
      "Schedules",
      "Add project",
      "Help and support",
    ]);
  });

  it("keeps the plain Usage item in MoreSheet when Usage in sidebar is disabled and opens Usage", async () => {
    await AsyncStorage.setItem(
      APP_SETTINGS_KEY,
      JSON.stringify({
        ...DEFAULT_CLIENT_SETTINGS,
        sidebarFooterItems: [{ key: "usage", visible: false }],
      }),
    );
    const container = mountControls();
    fireEvent.click(queryButton(container, "sidebar-more"));
    await waitFor(() => {
      expect(document.querySelector('[data-testid="sidebar-usage-icon"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-testid="sidebar-usage"]')).toBeNull();
    const sheet = document.querySelector(
      '[data-testid="sidebar-more-sheet-content"], [data-testid="sidebar-more-sheet"]',
    )!;
    const menuItems = Array.from(sheet.querySelectorAll('[role="menuitem"]')).map((node) =>
      node.textContent?.trim(),
    );
    expect(menuItems).toEqual([
      "Usage",
      "Archived",
      i18n.t("controlCenter.title"),
      "Schedules",
      "Add project",
      "Help and support",
    ]);

    fireEvent.click(document.querySelector<HTMLElement>('[data-testid="sidebar-usage-icon"]')!);
    await waitFor(() => {
      expect(document.querySelector('[data-testid="usage-modal"]')).not.toBeNull();
    });
  });
});
