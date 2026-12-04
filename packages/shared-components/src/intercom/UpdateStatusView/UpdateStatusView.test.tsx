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

import * as stories from "./UpdateStatusView.stories";
import {
    formatUpdateBytes,
    UpdateStatusView,
    type UpdateStatusViewActions,
    type UpdateStatusViewSnapshot,
} from "./UpdateStatusView";
import { MockViewModel } from "../../core/viewmodel/MockViewModel";

const {
    Downloading,
    DownloadingWithSteps,
    Idle,
    Checking,
    Verifying,
    Unpacking,
    Ready,
    ReadyWithoutNotes,
    ReadyAtWidths,
    Installing,
    Manual,
    Failed,
    FailedExpandedAtWidths,
} = composeStories(stories);

class TestViewModel extends MockViewModel<UpdateStatusViewSnapshot> implements UpdateStatusViewActions {
    public onToggleDetails = vi.fn();
    public onLater = vi.fn();
    public onRestart = vi.fn();
    public onRetry = vi.fn();
    public onOpenReleasePage = vi.fn();
    public onShowNotes = vi.fn();
}

const VERSION = "1.12.35-intercom.15";

describe("UpdateStatusView", () => {
    it("shows nothing while the updater is idle", () => {
        render(<Idle />);
        expect(screen.queryByTestId("intercom-update-status")).toBeNull();
    });

    it("shows a download under a short title, with how far it is under the bar", () => {
        render(<Downloading />);
        expect(screen.getByRole("status")).toHaveTextContent("Downloading update");
        expect(screen.getByTestId("intercom-update-version")).toHaveTextContent(`Lattice ${VERSION}`);
        expect(screen.getByTestId("intercom-update-progress")).toHaveTextContent("41 % · 78 MB / 186 MB · 12 MB/s");
        expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "42");
        expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "41 % · 78 MB / 186 MB · 12 MB/s");
        // The steps are hidden until asked for
        expect(screen.queryByRole("list")).toBeNull();
        expect(screen.queryByRole("button", { name: "Update" })).toBeNull();
    });

    it("leaves out what it does not know of a download", () => {
        const vm = new TestViewModel({
            phase: "downloading",
            latestVersion: VERSION,
            download: { done: 5_000_000, total: 0, bytesPerSecond: 0 },
            log: [],
            expanded: false,
        });
        render(<UpdateStatusView vm={vm} />);
        expect(screen.getByRole("status")).toHaveTextContent("Downloading update");
        expect(screen.getByTestId("intercom-update-progress").textContent).toBe("5 MB");
        expect(screen.getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");
    });

    it.each([
        ["checking", Checking, "Checking for updates…"],
        ["verifying", Verifying, "Verifying checksum…"],
        ["unpacking", Unpacking, "Unpacking…"],
        ["installing", Installing, "Restarting to update…"],
    ])("says what it does while %s, without a measure", (_phase, Story, text) => {
        render(<Story />);
        expect(screen.getByRole("status")).toHaveTextContent(text);
        expect(screen.getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");
    });

    it("offers the restart when the update is ready", async () => {
        const vm = new TestViewModel({ phase: "ready", latestVersion: VERSION, log: [], expanded: false });
        render(<UpdateStatusView vm={vm} />);
        expect(screen.getByRole("status")).toHaveTextContent("Update ready");
        expect(screen.getByTestId("intercom-update-version")).toHaveTextContent(`Lattice ${VERSION}`);
        await userEvent.click(screen.getByRole("button", { name: "Update" }));
        expect(vm.onRestart).toHaveBeenCalledTimes(1);
        expect(vm.onToggleDetails).not.toHaveBeenCalled();
    });

    it("renders the ready and the manual state", () => {
        const { unmount } = render(<Ready />);
        expect(screen.getByRole("button", { name: "Update" })).toBeEnabled();
        unmount();
        render(<Manual />);
        expect(screen.getByRole("status")).toHaveTextContent("Update available");
        expect(screen.getByRole("button", { name: "Release page" })).toBeEnabled();
    });

    it("leads to the release page where the install cannot update itself", async () => {
        const vm = new TestViewModel({ phase: "manual", latestVersion: VERSION, log: [], expanded: false });
        render(<UpdateStatusView vm={vm} />);
        await userEvent.click(screen.getByRole("button", { name: "Release page" }));
        expect(vm.onOpenReleasePage).toHaveBeenCalledTimes(1);
    });

    it("shows the last steps with their times when the title is clicked", async () => {
        const vm = new TestViewModel({
            phase: "verifying",
            latestVersion: VERSION,
            log: [{ time: "14:02:11", text: "Checking for updates…" }],
            expanded: false,
        });
        render(<UpdateStatusView vm={vm} />);
        const line = screen.getByRole("button", { name: "Verifying checksum…" });
        expect(line).toHaveAttribute("aria-expanded", "false");
        await userEvent.click(line);
        expect(vm.onToggleDetails).toHaveBeenCalledTimes(1);
    });

    it("says that the steps are shown", () => {
        const vm = new TestViewModel({
            phase: "verifying",
            latestVersion: VERSION,
            log: [],
            expanded: true,
        });
        render(<UpdateStatusView vm={vm} />);
        expect(screen.getByRole("button", { name: "Verifying checksum…" })).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByRole("list", { name: "Update steps" })).toHaveTextContent("Nothing yet");
    });

    it("lists the steps, oldest first", () => {
        render(<DownloadingWithSteps />);
        const items = within(screen.getByRole("list", { name: "Update steps" })).getAllByRole("listitem");
        expect(items.map((item) => item.textContent)).toEqual([
            "14:02:11 Checking for updates…",
            `14:02:12 Found ${VERSION}`,
            `14:02:19 Downloading ${VERSION} · 41 % · 78 MB / 186 MB · 12 MB/s`,
        ]);
    });

    it("keeps a failure in view, with a retry and its details", async () => {
        render(<Failed />);
        expect(screen.getByRole("status")).toHaveTextContent("The update failed");
        expect(screen.getByText("Error: Checksum mismatch for the download", { exact: false })).toBeInTheDocument();

        const vm = new TestViewModel({ phase: "error", latestVersion: VERSION, log: [], expanded: false });
        render(<UpdateStatusView vm={vm} />);
        await userEvent.click(screen.getAllByRole("button", { name: "Retry" }).at(-1)!);
        expect(vm.onRetry).toHaveBeenCalledTimes(1);
        await userEvent.click(screen.getAllByRole("button", { name: "Details" }).at(-1)!);
        expect(vm.onToggleDetails).toHaveBeenCalledTimes(1);
    });
});

describe("formatUpdateBytes", () => {
    it.each([
        [0, "0 B"],
        [999, "999 B"],
        [1500, "1.5 kB"],
        [78_000_000, "78 MB"],
        [2_150_000_000, "2.2 GB"],
        [NaN, "0 B"],
    ])("%d is %s", (bytes, text) => {
        expect(formatUpdateBytes(bytes)).toBe(text);
    });

    it("is one card for an update that is offered: the mark, what is new, Later and Update", async () => {
        const vm = new TestViewModel({
            phase: "ready",
            latestVersion: VERSION,
            log: [],
            expanded: false,
            summary: "Attachments wait above the composer.",
        });
        render(<UpdateStatusView vm={vm} />);
        expect(screen.getByTestId("lattice-mark")).toHaveAttribute("data-variant", "still");
        expect(screen.getByTestId("intercom-update-summary")).toHaveTextContent("Attachments wait above the composer.");
        // The title of an offer is no button: what is new is the way to the notes, and says so
        expect(screen.queryByRole("button", { name: "Update ready" })).toBeNull();
        const notes = screen.getByRole("button", { name: `What's new in Lattice ${VERSION}` });
        expect(notes.textContent).toContain("What's new");
        await userEvent.click(notes);
        expect(vm.onShowNotes).toHaveBeenCalledTimes(1);
        await userEvent.click(screen.getByRole("button", { name: "Later" }));
        expect(vm.onLater).toHaveBeenCalledTimes(1);
        expect(vm.onRestart).not.toHaveBeenCalled();
        expect(vm.onToggleDetails).not.toHaveBeenCalled();
    });

    it("offers What's new also where the notes gave no line", async () => {
        const { unmount } = render(<ReadyWithoutNotes />);
        expect(screen.queryByTestId("intercom-update-summary")).toBeNull();
        expect(screen.getByRole("button", { name: `What's new in Lattice ${VERSION}` })).toBeInTheDocument();
        unmount();
        const vm = new TestViewModel({ phase: "manual", latestVersion: VERSION, log: [], expanded: false });
        render(<UpdateStatusView vm={vm} />);
        await userEvent.click(screen.getByRole("button", { name: `What's new in Lattice ${VERSION}` }));
        expect(vm.onShowNotes).toHaveBeenCalledTimes(1);
    });

    it("never cuts off the title, the release or what is new", () => {
        render(<ReadyAtWidths />);
        for (const title of screen.getAllByRole("status")) {
            expect(getComputedStyle(title).textOverflow).not.toBe("ellipsis");
            expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth + 1);
        }
        for (const version of screen.getAllByTestId("intercom-update-version"))
            expect(version.scrollWidth).toBeLessThanOrEqual(version.clientWidth + 1);
        // Two lines of what is new at most, cut off at the end of the second
        for (const summary of screen.getAllByTestId("intercom-update-summary"))
            expect(getComputedStyle(summary).webkitLineClamp).toBe("2");
    });

    it("lays the buttons across the whole card, of one width while their words fit", () => {
        render(<ReadyAtWidths />);
        const cards = screen.getAllByTestId("intercom-update-status");
        for (const card of cards) {
            const later = within(card).getByRole("button", { name: "Later" });
            const update = within(card).getByRole("button", { name: "Update" });
            const mark = within(card).getByTestId("lattice-mark");
            // Under the mark too: the row starts where the mark does
            expect(Math.abs(later.getBoundingClientRect().left - mark.getBoundingClientRect().left)).toBeLessThan(1);
            expect(Math.abs(later.offsetWidth - update.offsetWidth)).toBeLessThanOrEqual(1);
            for (const button of [later, update]) expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
        }
    });

    it("never cuts off a button's words: a narrow card puts them one above the other", () => {
        render(<FailedExpandedAtWidths />);
        const buttons = screen
            .getAllByTestId("intercom-update-status")
            .flatMap((card) => within(card).getAllByRole("button", { name: /details|Retry/i }));
        expect(buttons).toHaveLength(8);
        for (const button of buttons) expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
    });

    it("has the bar of the download inside the card, and the mark moving, while something is on its way", () => {
        render(<Downloading />);
        const card = screen.getByTestId("intercom-update-status");
        expect(card).toContainElement(screen.getByRole("progressbar"));
        expect(screen.getByTestId("lattice-mark")).toHaveAttribute("data-variant", "loading");
        expect(screen.queryByRole("button", { name: "Later" })).toBeNull();
        expect(screen.queryByRole("button", { name: /What's new/ })).toBeNull();
    });

    it("offers Later beside the release page for an install that cannot replace itself", async () => {
        const vm = new TestViewModel({ phase: "manual", latestVersion: VERSION, log: [], expanded: false });
        render(<UpdateStatusView vm={vm} />);
        await userEvent.click(screen.getByRole("button", { name: "Release page" }));
        expect(vm.onOpenReleasePage).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("button", { name: "Later" })).toBeInTheDocument();
    });
});
