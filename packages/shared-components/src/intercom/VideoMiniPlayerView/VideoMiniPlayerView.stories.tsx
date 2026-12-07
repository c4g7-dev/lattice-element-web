/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import { fn } from "storybook/test";

import type { Meta, StoryObj } from "@storybook/react-vite";
import {
    VideoMiniPlayerView,
    type VideoMiniPlayerViewActions,
    type VideoMiniPlayerViewSnapshot,
} from "./VideoMiniPlayerView";
import { useMockedViewModel } from "../../core/viewmodel";

type Props = VideoMiniPlayerViewSnapshot & VideoMiniPlayerViewActions;

const Wrapper = ({ onTogglePaused, onBackToMessage, onFullScreen, onClose, ...snapshot }: Props): JSX.Element => {
    const vm = useMockedViewModel(snapshot, { onTogglePaused, onBackToMessage, onFullScreen, onClose });
    return (
        <VideoMiniPlayerView vm={vm}>
            <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", color: "#fff" }}>
                Player
            </div>
        </VideoMiniPlayerView>
    );
};

const meta = {
    title: "InterCom/VideoMiniPlayerView",
    component: Wrapper,
    tags: ["autodocs"],
    args: {
        title: "Building a weather station from a jam jar",
        providerName: "YouTube",
        onTogglePaused: fn(),
        onBackToMessage: fn(),
        onFullScreen: fn(),
        onClose: fn(),
    },
} satisfies Meta<typeof Wrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A video site's player, which has its own play button. */
export const VideoSite: Story = {};

/** The app's own player, for a video file or an uploaded video, playing. */
export const OwnPlayer: Story = { args: { title: "harbour-at-dusk.mp4", providerName: "", paused: false } };

/** The app's own player, paused. */
export const OwnPlayerPaused: Story = { args: { title: "harbour-at-dusk.mp4", providerName: "", paused: true } };

/** An upright video (a YouTube Short): the window upright, its screen 9:16. */
export const Upright: Story = {
    args: { title: "Three knots every sailor should know, in one minute", providerName: "YouTube", portrait: true },
};

/** An upright video in a short app window: a lower screen, the window as wide as its bar needs. */
export const UprightInShortWindow: Story = {
    args: {
        title: "Three knots every sailor should know, in one minute",
        providerName: "YouTube",
        portrait: true,
        screenHeight: 200,
    },
};
