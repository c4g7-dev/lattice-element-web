/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import { fn } from "storybook/test";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { WelcomeView, type WelcomeViewActions, type WelcomeViewSnapshot } from "./WelcomeView";
import { useMockedViewModel } from "../../core/viewmodel";

type Props = WelcomeViewSnapshot & WelcomeViewActions;

/** The dialog's frame: its surface, a hairline and the rounded corners */
const Wrapper = ({ onOpenChannel, onDismiss, ...snapshot }: Props): JSX.Element => {
    const vm = useMockedViewModel(snapshot, { onOpenChannel, onDismiss });
    return (
        <div
            style={{
                display: "inline-block",
                overflow: "hidden",
                borderRadius: 16,
                border: "1px solid var(--cpd-color-gray-400)",
                background: "var(--cpd-color-bg-canvas-default)",
            }}
        >
            <WelcomeView vm={vm} />
        </div>
    );
};

const meta = {
    title: "InterCom/WelcomeView",
    component: Wrapper,
    tags: ["autodocs"],
    args: {
        spaceId: "!harbour:example.org",
        spaceName: "Weather Harbour",
        description: "A harbour for people who build weather stations. Say hi, then show us yours.",
        channels: [
            {
                roomId: "!rules:example.org",
                title: "Read the rules",
                emoji: "📜",
                kind: "text",
                name: "rules",
                joining: false,
            },
            {
                roomId: "!hello:example.org",
                title: "Say hello",
                emoji: "👋",
                kind: "text",
                name: "hello",
                joining: false,
            },
            { roomId: "!builds:example.org", title: "Show your station", kind: "text", name: "builds", joining: false },
            { roomId: "!deck:example.org", title: "Hang out on deck", kind: "voice", name: "Deck", joining: false },
        ],
        onOpenChannel: fn(),
        onDismiss: fn(),
    },
} satisfies Meta<typeof Wrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const DescriptionOnly: Story = {
    args: { channels: [] },
};

export const ChannelsOnly: Story = {
    args: { description: undefined },
};

export const Joining: Story = {
    args: {
        channels: [
            {
                roomId: "!hello:example.org",
                title: "Say hello",
                emoji: "👋",
                kind: "text",
                name: "hello",
                joining: true,
            },
            { roomId: "!builds:example.org", title: "Show your station", kind: "text", joining: false },
        ],
    },
};

export const JoinFailed: Story = {
    args: {
        channels: [
            {
                roomId: "!hello:example.org",
                title: "Say hello",
                emoji: "👋",
                kind: "text",
                name: "hello",
                joining: false,
                error: "You are not allowed to join this channel.",
            },
            { roomId: "!builds:example.org", title: "Show your station", kind: "text", name: "builds", joining: false },
        ],
    },
};

export const LongText: Story = {
    args: {
        spaceName: "The very long-named society of amateur meteorologists and barometer collectors",
        description:
            "Line one of a description that runs on for a while.\nLine two, after a break.\n\n" +
            "A third paragraph, which says the same thing again in different words so that it wraps.",
        channels: [
            {
                roomId: "!long:example.org",
                title: "A title of forty characters, give or tak",
                emoji: "🌦️",
                kind: "text",
                name: "an-exceedingly-long-channel-name-that-will-not-fit",
                joining: false,
            },
        ],
    },
};
