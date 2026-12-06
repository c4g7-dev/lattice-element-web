/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { fireEvent, render, screen, within } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import * as stories from "./WelcomeSettingsView.stories";
import {
    WelcomeSettingsView,
    type WelcomeSettingsViewActions,
    type WelcomeSettingsViewSnapshot,
} from "./WelcomeSettingsView";
import { MockViewModel } from "../../core/viewmodel/MockViewModel";

const { Default, Empty, Edited, Full, Problems, NoChannelsInSpace, SaveFailed } = composeStories(stories);

class TestViewModel extends MockViewModel<WelcomeSettingsViewSnapshot> implements WelcomeSettingsViewActions {
    public setEnabled = vi.fn();
    public setDescription = vi.fn();
    public addChannel = vi.fn();
    public removeChannel = vi.fn();
    public moveChannel = vi.fn();
    public setChannelRoom = vi.fn();
    public setChannelTitle = vi.fn();
    public setChannelEmoji = vi.fn();
    public preview = vi.fn();
    public save = vi.fn();
    public cancel = vi.fn();
}

function vmOf(story: { args: Partial<WelcomeSettingsViewSnapshot> }): TestViewModel {
    const {
        enabled,
        description,
        descriptionLength,
        channels,
        options,
        limits,
        canAddChannel,
        canPreview,
        dirty,
        canSave,
        saving,
        saveFailed,
    } = story.args as WelcomeSettingsViewSnapshot;
    return new TestViewModel({
        enabled,
        description,
        descriptionLength,
        channels,
        options,
        limits,
        canAddChannel,
        canPreview,
        dirty,
        canSave,
        saving,
        saveFailed,
    });
}

const rows = (): HTMLElement[] => within(screen.getByRole("list")).getAllByRole("listitem");

describe("WelcomeSettingsView", () => {
    it("shows the switch, the description with its counter and a row per channel", () => {
        render(<Default />);
        expect(screen.getByRole("switch", { name: "Show a welcome screen to new members" })).toBeChecked();
        expect(screen.getByRole("textbox", { name: "Description" })).toHaveValue(
            "A harbour for people who build weather stations. Say hi, then show us yours.",
        );
        expect(screen.getByText("76/300")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Channels to get started in" })).toBeInTheDocument();
        expect(screen.getByText("3/5")).toBeInTheDocument();
        expect(rows()).toHaveLength(3);
        const first = rows()[0];
        expect(within(first).getByRole("combobox", { name: "Channel 1" })).toHaveValue("!rules:example.org");
        expect(within(first).getByRole("textbox", { name: "Title of channel 1" })).toHaveValue("Read the rules");
        expect(within(first).getByRole("textbox", { name: "Emoji of channel 1" })).toHaveValue("📜");
        expect(within(first).getByText("14/40")).toBeInTheDocument();
    });

    it("offers the space's channels, those of other rows disabled, a voice channel named as one", () => {
        render(<Default />);
        const picker = within(rows()[1]).getByRole("combobox", { name: "Channel 2" });
        const options = within(picker).getAllByRole("option") as HTMLOptionElement[];
        expect(options.map((o) => [o.textContent, o.disabled])).toEqual([
            ["#rules", true],
            ["#hello", false],
            ["#builds", true],
            ["#forecasts", false],
            ["Deck · Voice channel", false],
        ]);
    });

    it("hints at what shows without an emoji: # for a text channel, nothing for a voice one", () => {
        render(<Full />);
        expect(within(rows()[2]).getByRole("textbox", { name: "Emoji of channel 3" })).toHaveAttribute(
            "placeholder",
            "#",
        );
        expect(within(rows()[4]).getByRole("textbox", { name: "Emoji of channel 5" })).not.toHaveAttribute(
            "placeholder",
        );
    });

    it("passes on what is edited", async () => {
        const user = userEvent.setup();
        const vm = vmOf(Default);
        render(<WelcomeSettingsView vm={vm} />);
        await user.click(screen.getByRole("switch", { name: "Show a welcome screen to new members" }));
        expect(vm.setEnabled).toHaveBeenCalledWith(false);
        await user.type(screen.getByRole("textbox", { name: "Description" }), "!");
        expect(vm.setDescription).toHaveBeenLastCalledWith(expect.stringMatching(/yours\.!$/));
        await user.selectOptions(screen.getByRole("combobox", { name: "Channel 2" }), "!forecasts:example.org");
        expect(vm.setChannelRoom).toHaveBeenCalledWith("b", "!forecasts:example.org");
        await user.type(screen.getByRole("textbox", { name: "Title of channel 3" }), "s");
        expect(vm.setChannelTitle).toHaveBeenLastCalledWith("c", "Show your stations");
        fireEvent.change(screen.getByRole("textbox", { name: "Emoji of channel 3" }), { target: { value: "📡" } });
        expect(vm.setChannelEmoji).toHaveBeenLastCalledWith("c", "📡");
    });

    it("moves and removes channels, the first not up and the last not down", async () => {
        const user = userEvent.setup();
        const vm = vmOf(Default);
        render(<WelcomeSettingsView vm={vm} />);
        expect(screen.getByRole("button", { name: "Move channel 1 up" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Move channel 3 down" })).toBeDisabled();
        await user.click(screen.getByRole("button", { name: "Move channel 2 up" }));
        expect(vm.moveChannel).toHaveBeenLastCalledWith("b", 0);
        await user.click(screen.getByRole("button", { name: "Move channel 2 down" }));
        expect(vm.moveChannel).toHaveBeenLastCalledWith("b", 2);
        await user.click(screen.getByRole("button", { name: "Remove channel 1" }));
        expect(vm.removeChannel).toHaveBeenCalledWith("a");
    });

    it("adds a channel, but not past five", async () => {
        const user = userEvent.setup();
        const vm = vmOf(Default);
        const { unmount } = render(<WelcomeSettingsView vm={vm} />);
        await user.click(screen.getByRole("button", { name: "Add channel" }));
        expect(vm.addChannel).toHaveBeenCalled();
        unmount();
        render(<Full />);
        expect(screen.getByText("5/5")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Add channel" })).toBeDisabled();
    });

    it("saves and cancels only once something was changed, and previews", async () => {
        const user = userEvent.setup();
        const { unmount } = render(<Default />);
        expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
        unmount();
        const vm = vmOf(Edited);
        render(<WelcomeSettingsView vm={vm} />);
        await user.click(screen.getByRole("button", { name: "Save" }));
        await user.click(screen.getByRole("button", { name: "Cancel" }));
        await user.click(screen.getByRole("button", { name: "Preview" }));
        expect(vm.save).toHaveBeenCalled();
        expect(vm.cancel).toHaveBeenCalled();
        expect(vm.preview).toHaveBeenCalled();
    });

    it("says what is wrong, and does not save it", () => {
        render(<Problems />);
        expect(screen.getByText("312/300")).toBeInTheDocument();
        expect(screen.getByText("A description has 300 characters at most.")).toBeInTheDocument();
        expect(screen.getByRole("textbox", { name: "Description" })).toBeInvalid();
        expect(within(rows()[0]).getByText("Give the channel a title.")).toBeInTheDocument();
        expect(within(rows()[1]).getByText(/A title has 40 characters at most\./)).toBeInTheDocument();
        expect(within(rows()[1]).getByText(/An emoji has 8 characters at most\./)).toBeInTheDocument();
        expect(within(rows()[1]).getByRole("textbox", { name: "Emoji of channel 2" })).toBeInvalid();
        expect(
            within(rows()[2]).getByText("This room is not in the space any more, so it is not shown."),
        ).toBeVisible();
        expect(within(rows()[2]).getByRole("combobox", { name: "Channel 3" })).toHaveDisplayValue(
            "A room no longer in this space",
        );
        expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    });

    it("says when the space has no channels, and when saving failed", () => {
        const { unmount } = render(<NoChannelsInSpace />);
        expect(screen.getByText("This space has no channels yet.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Add channel" })).toBeDisabled();
        unmount();
        render(<SaveFailed />);
        expect(screen.getByRole("alert")).toHaveTextContent("The welcome screen could not be saved. Try again.");
    });

    it("has nothing to preview without a description or a channel", () => {
        render(<Empty />);
        expect(screen.getByRole("switch")).not.toBeChecked();
        expect(screen.getByRole("button", { name: "Preview" })).toBeDisabled();
        expect(screen.queryByRole("list")).toBeNull();
    });

    it("draws the app's emoji picker next to each emoji field", async () => {
        const user = userEvent.setup();
        const vm = vmOf(Default);
        render(
            <WelcomeSettingsView
                vm={vm}
                renderEmojiPicker={({ label, onPick }) => (
                    <button type="button" onClick={() => onPick("🌊")}>
                        {label}
                    </button>
                )}
            />,
        );
        await user.click(screen.getByRole("button", { name: "Pick an emoji for channel 2" }));
        expect(vm.setChannelEmoji).toHaveBeenCalledWith("b", "🌊");
    });
});
