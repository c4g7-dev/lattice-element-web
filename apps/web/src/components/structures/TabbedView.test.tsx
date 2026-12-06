/*
Copyright 2024 New Vector Ltd.
Copyright 2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, vi } from "vitest";
import React from "react";
import { act, fireEvent, render } from "test-utils-rtl";
import { SettingsSolidIcon, VisibilityOnIcon, LabsIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import TabbedView, { Tab, TabLocation } from "./TabbedView";
import { type NonEmptyArray } from "../../@types/common";
import { _t } from "../../languageHandler";
import UIStore from "../../stores/UIStore";

describe("<TabbedView />", () => {
    const generalTab = new Tab("GENERAL", "common|general", <SettingsSolidIcon />, <div>general</div>);
    const labsTab = new Tab("LABS", "common|labs", <LabsIcon />, <div>labs</div>);
    const appearanceTab = new Tab("APPEARANCE", "common|appearance", <VisibilityOnIcon />, <div>appearance</div>);
    const defaultProps = {
        tabLocation: TabLocation.LEFT,
        tabs: [generalTab, labsTab, appearanceTab] as NonEmptyArray<Tab<any>>,
        onChange: () => {},
    };
    const getComponent = (
        props: {
            activeTabId: "GENERAL" | "LABS" | "APPEARANCE";
            onChange?: () => any;
            tabs?: NonEmptyArray<Tab<any>>;
        } = {
            activeTabId: "GENERAL",
        },
    ): React.ReactElement => <TabbedView {...defaultProps} {...props} />;

    const getTabTestId = (tab: Tab<string>): string => `settings-tab-${tab.id}`;
    const getActiveTab = (container: HTMLElement): Element | undefined =>
        container.getElementsByClassName("mx_TabbedView_tabLabel_active")[0];
    const getActiveTabBody = (container: HTMLElement): Element | undefined =>
        container.getElementsByClassName("mx_TabbedView_tabPanel")[0];

    it("renders tabs", () => {
        const { container } = render(getComponent());
        expect(container).toMatchSnapshot();
    });

    it("renders activeTabId tab as active when valid", () => {
        const { container } = render(getComponent({ activeTabId: appearanceTab.id }));
        expect(getActiveTab(container)?.textContent).toEqual(_t(appearanceTab.label));
        expect(getActiveTabBody(container)?.textContent).toEqual("appearance");
    });

    it("calls onchange on on tab click", () => {
        const onChange = vi.fn();
        const { getByTestId } = render(getComponent({ activeTabId: "GENERAL", onChange }));

        act(() => {
            fireEvent.click(getByTestId(getTabTestId(appearanceTab)));
        });

        expect(onChange).toHaveBeenCalledWith(appearanceTab.id);
    });

    it("keeps same tab active when order of tabs changes", () => {
        // start with middle tab active
        const { container, rerender } = render(getComponent({ activeTabId: labsTab.id }));

        expect(getActiveTab(container)?.textContent).toEqual(_t(labsTab.label));

        rerender(getComponent({ tabs: [labsTab, generalTab, appearanceTab], activeTabId: labsTab.id }));

        // labs tab still active
        expect(getActiveTab(container)?.textContent).toEqual(_t(labsTab.label));
    });

    it("Lattice: shows the headings it is given above the tabs, outside the tabs", () => {
        const tabHeading = vi.fn((tab: Tab<string>, previous: Tab<string> | undefined) =>
            tab.id === "GENERAL" ? "First" : previous?.id === "LABS" ? "Last" : null,
        );
        const { container, getAllByRole } = render(
            <TabbedView {...defaultProps} activeTabId="GENERAL" tabHeading={tabHeading} />,
        );

        expect(tabHeading.mock.calls.map(([tab, previous]) => [tab.id, previous?.id])).toEqual([
            ["GENERAL", undefined],
            ["LABS", "GENERAL"],
            ["APPEARANCE", "LABS"],
        ]);
        const list = container.querySelector("[role=tablist]")!;
        expect([...list.children].map((li) => li.getAttribute("role") + ":" + li.textContent)).toEqual([
            "presentation:First",
            "tab:" + _t(generalTab.label),
            "tab:" + _t(labsTab.label),
            "presentation:Last",
            "tab:" + _t(appearanceTab.label),
        ]);
        // Still three tabs to go through
        expect(getAllByRole("tab")).toHaveLength(3);
    });

    it("Lattice: shows the active tab's label above its panel when asked", () => {
        const { container, rerender } = render(getComponent({ activeTabId: "LABS" }));
        expect(container.querySelector(".mx_TabbedView_panelTitle")).toBeNull();

        rerender(<TabbedView {...defaultProps} activeTabId="LABS" panelTitle={true} />);
        const title = container.querySelector(".mx_TabbedView_tabPanel h2.mx_TabbedView_panelTitle");
        expect(title?.textContent).toEqual(_t(labsTab.label));
        // Above the tab's content, scrolling with it
        expect(title?.nextSibling?.textContent).toEqual("labs");
    });

    it("Lattice: gives the tabs their label as a tooltip below the width the labels are hidden at", () => {
        const width = UIStore.instance.windowWidth;
        UIStore.instance.windowWidth = 800;
        try {
            // Below 1024 by default, as `responsive`
            const { getByTestId, rerender } = render(getComponent());
            expect(getByTestId(getTabTestId(labsTab))).toHaveAttribute("aria-label", _t(labsTab.label));

            // The labels are still shown at 800: no tooltip
            rerender(<TabbedView {...defaultProps} activeTabId="GENERAL" labelsHiddenBelow={640} />);
            expect(getByTestId(getTabTestId(labsTab))).not.toHaveAttribute("aria-label");
        } finally {
            UIStore.instance.windowWidth = width;
        }
    });
});
