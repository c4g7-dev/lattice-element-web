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
    type WelcomeSettingsChannel,
    WelcomeSettingsView,
    type WelcomeSettingsViewActions,
    type WelcomeSettingsViewSnapshot,
} from "./WelcomeSettingsView";
import { useMockedViewModel } from "../../core/viewmodel";

type Props = WelcomeSettingsViewSnapshot & WelcomeSettingsViewActions;

const Wrapper = ({
    setEnabled,
    setDescription,
    addChannel,
    removeChannel,
    moveChannel,
    setChannelRoom,
    setChannelTitle,
    setChannelEmoji,
    preview,
    save,
    cancel,
    ...snapshot
}: Props): JSX.Element => {
    const vm = useMockedViewModel(snapshot, {
        setEnabled,
        setDescription,
        addChannel,
        removeChannel,
        moveChannel,
        setChannelRoom,
        setChannelTitle,
        setChannelEmoji,
        preview,
        save,
        cancel,
    });
    return <WelcomeSettingsView vm={vm} />;
};

const DESCRIPTION = "A harbour for people who build weather stations. Say hi, then show us yours.";

const row = (key: string, roomId: string, title: string, emoji = ""): WelcomeSettingsChannel => ({
    key,
    roomId,
    title,
    titleLength: Array.from(title).length,
    emoji,
    emojiTooLong: false,
    notInSpace: false,
});

const meta = {
    title: "InterCom/WelcomeSettingsView",
    component: Wrapper,
    tags: ["autodocs"],
    args: {
        enabled: true,
        description: DESCRIPTION,
        descriptionLength: DESCRIPTION.length,
        channels: [
            row("a", "!rules:example.org", "Read the rules", "📜"),
            row("b", "!hello:example.org", "Say hello", "👋"),
            row("c", "!builds:example.org", "Show your station"),
        ],
        options: [
            { roomId: "!rules:example.org", name: "rules", kind: "text" },
            { roomId: "!hello:example.org", name: "hello", kind: "text" },
            { roomId: "!builds:example.org", name: "builds", kind: "text" },
            { roomId: "!forecasts:example.org", name: "forecasts", kind: "text" },
            { roomId: "!deck:example.org", name: "Deck", kind: "voice" },
        ],
        limits: { description: 300, title: 40, emoji: 8, channels: 5 },
        canAddChannel: true,
        canPreview: true,
        dirty: false,
        canSave: true,
        saving: false,
        saveFailed: false,
        setEnabled: fn(),
        setDescription: fn(),
        addChannel: fn(),
        removeChannel: fn(),
        moveChannel: fn(),
        setChannelRoom: fn(),
        setChannelTitle: fn(),
        setChannelEmoji: fn(),
        preview: fn(),
        save: fn(),
        cancel: fn(),
    },
} satisfies Meta<typeof Wrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
    args: { enabled: false, description: "", descriptionLength: 0, channels: [], canPreview: false },
};

export const Edited: Story = {
    args: { dirty: true },
};

export const Full: Story = {
    args: {
        channels: [
            row("a", "!rules:example.org", "Read the rules", "📜"),
            row("b", "!hello:example.org", "Say hello", "👋"),
            row("c", "!builds:example.org", "Show your station"),
            row("d", "!forecasts:example.org", "Tomorrow's weather", "🌦️"),
            row("e", "!deck:example.org", "Hang out on deck"),
        ],
        canAddChannel: false,
        dirty: true,
    },
};

export const Problems: Story = {
    args: {
        description: "d".repeat(312),
        descriptionLength: 312,
        channels: [
            { ...row("a", "!rules:example.org", ""), titleProblem: "empty" },
            {
                ...row("b", "!hello:example.org", "A title that goes on far longer than forty", "🌧🌧🌧🌧🌧🌧🌧🌧🌧"),
                titleProblem: "too_long",
                emojiTooLong: true,
            },
            { ...row("c", "!gone:example.org", "An old channel"), notInSpace: true },
        ],
        dirty: true,
        canSave: false,
    },
};

export const NoChannelsInSpace: Story = {
    args: { channels: [], options: [], canAddChannel: false },
};

export const SaveFailed: Story = {
    args: { dirty: true, saveFailed: true },
};
