/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { fireEvent, render, screen, within } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import React from "react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";

import * as stories from "./VideoMiniPlayerView.stories";
import {
    VideoMiniPlayerView,
    type VideoMiniPlayerViewActions,
    type VideoMiniPlayerViewSnapshot,
} from "./VideoMiniPlayerView";
import { MockViewModel } from "../../core/viewmodel/MockViewModel";

const { VideoSite, OwnPlayerPaused } = composeStories(stories);

class TestViewModel extends MockViewModel<VideoMiniPlayerViewSnapshot> implements VideoMiniPlayerViewActions {
    public onTogglePaused = vi.fn();
    public onBackToMessage = vi.fn();
    public onFullScreen = vi.fn();
    public onClose = vi.fn();
}

describe("VideoMiniPlayerView", () => {
    it("shows the provider, the title, the buttons and the player of a video site", () => {
        render(<VideoSite />);
        const window = screen.getByRole("region", { name: "Mini player" });
        expect(within(window).getByText("YouTube")).toBeInTheDocument();
        expect(within(window).getByText("Building a weather station from a jam jar")).toBeInTheDocument();
        expect(within(window).getByText("Player")).toBeInTheDocument();
        // The site's player has its own play button
        expect(
            within(window)
                .getAllByRole("button")
                .map((b) => b.getAttribute("aria-label")),
        ).toEqual(["Back to the message", "Full screen", "Close"]);
        expect(window).toMatchSnapshot();
    });

    it("has play and pause for the app's own player", () => {
        render(<OwnPlayerPaused />);
        expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    });

    it("calls each action", async () => {
        const vm = new TestViewModel({ title: "clip.mp4", providerName: "", paused: false });
        render(<VideoMiniPlayerView vm={vm} />);
        await userEvent.click(screen.getByRole("button", { name: "Pause" }));
        await userEvent.click(screen.getByRole("button", { name: "Back to the message" }));
        await userEvent.click(screen.getByRole("button", { name: "Full screen" }));
        await userEvent.click(screen.getByRole("button", { name: "Close" }));
        expect(vm.onTogglePaused).toHaveBeenCalledTimes(1);
        expect(vm.onBackToMessage).toHaveBeenCalledTimes(1);
        expect(vm.onFullScreen).toHaveBeenCalledTimes(1);
        expect(vm.onClose).toHaveBeenCalledTimes(1);
    });

    it("is dragged by its bar, and keeps double clicks to itself", () => {
        const onStartMoving = vi.fn();
        const onDoubleClick = vi.fn();
        const vm = new TestViewModel({ title: "clip.mp4", providerName: "" });
        render(
            <div onDoubleClick={onDoubleClick}>
                <VideoMiniPlayerView vm={vm} onStartMoving={onStartMoving} />
            </div>,
        );
        fireEvent.mouseDown(screen.getByText("clip.mp4"));
        expect(onStartMoving).toHaveBeenCalled();
        fireEvent.doubleClick(screen.getByText("clip.mp4"));
        expect(onDoubleClick).not.toHaveBeenCalled();
    });
});
