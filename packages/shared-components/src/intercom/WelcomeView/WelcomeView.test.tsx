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

import * as stories from "./WelcomeView.stories";
import { WelcomeView, type WelcomeViewActions, type WelcomeViewSnapshot } from "./WelcomeView";
import { MockViewModel } from "../../core/viewmodel/MockViewModel";

const { Default, DescriptionOnly, ChannelsOnly, Joining, JoinFailed } = composeStories(stories);

class TestViewModel extends MockViewModel<WelcomeViewSnapshot> implements WelcomeViewActions {
    public onOpenChannel = vi.fn();
    public onDismiss = vi.fn();
}

const vmOf = (story: { args: Partial<WelcomeViewSnapshot> }): TestViewModel => {
    const { spaceId, spaceName, spaceAvatarUrl, description, channels } = story.args as WelcomeViewSnapshot;
    return new TestViewModel({ spaceId, spaceName, spaceAvatarUrl, description, channels });
};

const rows = (): HTMLElement[] => within(screen.getByRole("list")).getAllByRole("button");

describe("WelcomeView", () => {
    it("shows the space's avatar, the title, the description and Get started", () => {
        render(<Default />);
        const view = screen.getByRole("region", { name: "Welcome to Weather Harbour!" });
        expect(within(view).getByRole("heading", { level: 2, name: "Welcome to Weather Harbour!" })).toBeVisible();
        expect(within(view).getByText(/A harbour for people who build weather stations/)).toBeVisible();
        expect(within(view).getByRole("heading", { level: 3, name: "Get started" })).toBeVisible();
        // The initial of the space stands in for its picture
        expect(within(view).getByText("W")).toBeVisible();
    });

    it("lists a row per channel: its emoji or sign, its title and its name", () => {
        render(<Default />);
        expect(rows().map((row) => row.textContent)).toEqual([
            "📜Read the rules#rules",
            "👋Say hello#hello",
            "Show your station#builds",
            "Hang out on deckDeck · Voice channel",
        ]);
    });

    it("starts with the focus on the first channel, or on Got it where there is none", () => {
        const { unmount } = render(<Default />);
        expect(rows()[0]).toHaveFocus();
        unmount();
        render(<DescriptionOnly />);
        expect(screen.queryByRole("heading", { name: "Get started" })).toBeNull();
        expect(screen.getByRole("button", { name: "Got it" })).toHaveFocus();
    });

    it("leaves out the description where there is none", () => {
        render(<ChannelsOnly />);
        expect(screen.queryByText(/A harbour/)).toBeNull();
        expect(rows()).toHaveLength(4);
    });

    it("keeps the description's line breaks", () => {
        render(<WelcomeView vm={new TestViewModel({ ...vmOf(Default).getSnapshot(), description: "One\nTwo" })} />);
        expect(getComputedStyle(screen.getByText(/One/)).whiteSpace).toBe("pre-line");
    });

    it("opens a channel when its row is clicked", async () => {
        const user = userEvent.setup();
        const vm = vmOf(Default);
        render(<WelcomeView vm={vm} />);
        await user.click(rows()[1]);
        expect(vm.onOpenChannel).toHaveBeenCalledWith("!hello:example.org");
    });

    it("shows a spinner in a row being joined, and does not join it twice", async () => {
        const user = userEvent.setup();
        const vm = vmOf(Joining);
        render(<WelcomeView vm={vm} />);
        expect(rows()[0]).toHaveAttribute("aria-busy", "true");
        expect(within(rows()[0]).getByRole("img", { name: "Joining…" })).toBeInTheDocument();
        await user.click(rows()[0]);
        expect(vm.onOpenChannel).not.toHaveBeenCalled();
    });

    it("shows why a channel could not be joined under its row", () => {
        render(<JoinFailed />);
        const alert = screen.getByRole("alert");
        expect(alert).toHaveTextContent("You are not allowed to join this channel.");
        expect(rows()[0]).toHaveAccessibleDescription("You are not allowed to join this channel.");
        expect(rows()[0].closest("li")).toContainElement(alert);
    });

    it("is put away with Got it and with Close", async () => {
        const user = userEvent.setup();
        const vm = vmOf(Default);
        render(<WelcomeView vm={vm} />);
        await user.click(screen.getByRole("button", { name: "Got it" }));
        await user.click(screen.getByRole("button", { name: "Close" }));
        expect(vm.onDismiss).toHaveBeenCalledTimes(2);
    });
});
