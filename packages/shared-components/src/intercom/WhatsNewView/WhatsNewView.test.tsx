/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render, screen, within } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import React from "react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";

import * as stories from "./WhatsNewView.stories";
import { WhatsNewView, type WhatsNewViewActions, type WhatsNewViewSnapshot } from "./WhatsNewView";
import { MockViewModel } from "../../core/viewmodel/MockViewModel";

const { Default, WithoutPicture, EarlierExpanded, OlderNotes, Nothing } = composeStories(stories);

class TestViewModel extends MockViewModel<WhatsNewViewSnapshot> implements WhatsNewViewActions {
    public onToggleEarlier = vi.fn();
    public onDismiss = vi.fn();
}

const VERSION = "1.12.36-intercom.20";
const RELEASE = `https://github.com/c4g7-dev/InterCom/releases/tag/v${VERSION}`;

const snapshot = (extra: Partial<WhatsNewViewSnapshot> = {}): WhatsNewViewSnapshot => ({
    version: VERSION,
    date: "5 December 2026",
    sections: [{ category: "new", items: [{ title: "Roles with colours", text: [{ text: "Names take colours." }] }] }],
    earlier: [],
    releaseUrl: RELEASE,
    ...extra,
});

describe("WhatsNewView", () => {
    it("shows the release's picture, the title with the version and the day, and the sections in order", () => {
        render(<Default />);
        const view = screen.getByRole("region", { name: "What's new" });
        expect(within(view).getByRole("heading", { level: 2, name: "What's new" })).toBeInTheDocument();
        expect(within(view).getByText(`${VERSION} · 5 December 2026`)).toBeInTheDocument();
        expect(within(view).getByRole("img", { name: "A view of the hills" })).toBeInTheDocument();
        expect(screen.queryByTestId("intercom-whats-new-band")).toBeNull();

        expect(
            within(view)
                .getAllByRole("heading", { level: 3 })
                .map((h) => h.textContent),
        ).toEqual(["New", "Improved", "Fixed", `Also in 1.12.36-intercom.19`]);
        const lists = within(view).getAllByRole("list");
        expect(lists.map((list) => within(list).getAllByRole("listitem").length)).toEqual([2, 1, 1]);
        const first = within(lists[0]).getAllByRole("listitem")[0];
        expect(within(first).getByText("Roles with colours")).toBeInTheDocument();
        expect(within(first).getByText("Names take the colour of a member's highest role.")).toBeInTheDocument();
        // Each section carries its colour
        expect(lists.map((list) => list.closest("section")?.dataset.category)).toEqual(["new", "improved", "fixed"]);
    });

    it("shows a band with the mark where there is no picture, and the version alone without a day", () => {
        render(<WithoutPicture />);
        expect(screen.queryByRole("img")).toBeNull();
        const band = screen.getByTestId("intercom-whats-new-band");
        expect(band).toHaveAttribute("aria-hidden", "true");
        expect(within(band).getByTestId("lattice-mark")).toHaveAttribute("data-variant", "still");
        expect(screen.getByText(VERSION)).toBeInTheDocument();
        expect(screen.queryByText(/·/)).toBeNull();
    });

    it("shows an earlier release as a closed row that opens it", async () => {
        const vm = new TestViewModel(
            snapshot({
                earlier: [
                    {
                        version: "1.12.36-intercom.19",
                        expanded: false,
                        sections: [{ category: "changes", items: [{ text: [{ text: "Hidden while closed." }] }] }],
                    },
                ],
            }),
        );
        render(<WhatsNewView vm={vm} />);
        const row = screen.getByRole("button", { name: "Also in 1.12.36-intercom.19" });
        expect(row).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByText("Hidden while closed.")).toBeNull();
        await userEvent.click(row);
        expect(vm.onToggleEarlier).toHaveBeenCalledWith("1.12.36-intercom.19");
    });

    it("shows an open earlier release with its own sections", () => {
        render(<EarlierExpanded />);
        const row = screen.getByRole("button", { name: "Also in 1.12.36-intercom.19" });
        expect(row).toHaveAttribute("aria-expanded", "true");
        const body = document.getElementById(row.getAttribute("aria-controls")!)!;
        expect(within(body).getByRole("heading", { level: 4, name: "What changed" })).toBeInTheDocument();
        expect(within(body).getByText(".well-known/matrix/client").tagName).toBe("CODE");
        expect(within(body).getByText("The attachment tray's tests run in Playwright.")).toBeInTheDocument();
    });

    it("shows notes without highlights under What changed, a change without a lead as its sentence alone", () => {
        render(<OlderNotes />);
        expect(screen.getByRole("heading", { level: 3, name: "What changed" })).toBeInTheDocument();
        const items = screen.getAllByRole("listitem");
        expect(items).toHaveLength(2);
        expect(items[1]).toHaveTextContent("The attachment tray's tests run in Playwright.");
        expect(screen.queryByRole("button", { name: /Also in/ })).toBeNull();
    });

    it("says so where the notes give nothing to list", () => {
        render(<Nothing />);
        expect(screen.queryByRole("list")).toBeNull();
        expect(screen.getByText("The full release notes say what changed.")).toBeInTheDocument();
    });

    it("leads to the release's page, and is put away with Got it, which has the focus, or with Close", async () => {
        const vm = new TestViewModel(snapshot());
        render(<WhatsNewView vm={vm} />);
        const all = screen.getByRole("link", { name: "Full release notes" });
        expect(all).toHaveAttribute("href", RELEASE);
        expect(all).toHaveAttribute("target", "_blank");
        expect(all).toHaveAttribute("rel", "noreferrer noopener");

        const gotIt = screen.getByRole("button", { name: "Got it" });
        expect(gotIt).toHaveFocus();
        await userEvent.click(gotIt);
        await userEvent.click(screen.getByRole("button", { name: "Close" }));
        expect(vm.onDismiss).toHaveBeenCalledTimes(2);
    });

    it("scrolls within its frame, which never grows past the window", () => {
        const sections = [
            {
                category: "new" as const,
                items: Array.from({ length: 40 }, (_, i) => ({ title: `Item ${i}`, text: [{ text: "Words." }] })),
            },
        ];
        render(<WhatsNewView vm={new TestViewModel(snapshot({ sections }))} />);
        const view = screen.getByTestId("intercom-whats-new");
        expect(view.getBoundingClientRect().height).toBeLessThanOrEqual(window.innerHeight * 0.8 + 1);
        const scroller = view.firstElementChild as HTMLElement;
        expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
        expect(scroller).toHaveAttribute("tabindex", "0");
        // The foot stays in view
        const foot = screen.getByRole("button", { name: "Got it" }).getBoundingClientRect();
        expect(foot.bottom).toBeLessThanOrEqual(view.getBoundingClientRect().bottom);
    });
});
