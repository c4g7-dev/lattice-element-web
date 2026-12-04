/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import { fn } from "storybook/test";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { UpdateStatusView, type UpdateStatusViewActions, type UpdateStatusViewSnapshot } from "./UpdateStatusView";
import { useMockedViewModel } from "../../core/viewmodel";

type Props = UpdateStatusViewSnapshot & UpdateStatusViewActions;

const Wrapper = ({
    onToggleDetails,
    onLater,
    onRestart,
    onRetry,
    onOpenReleasePage,
    onShowNotes,
    ...rest
}: Props): JSX.Element => {
    const vm = useMockedViewModel(rest, {
        onToggleDetails,
        onLater,
        onRestart,
        onRetry,
        onOpenReleasePage,
        onShowNotes,
    });
    return (
        <div style={{ width: 320 }}>
            <UpdateStatusView vm={vm} />
        </div>
    );
};

const VERSION = "1.12.35-intercom.15";
const steps = [
    { time: "14:02:11", text: "Checking for updates…" },
    { time: "14:02:12", text: `Found ${VERSION}` },
    { time: "14:02:19", text: `Downloading ${VERSION} · 41 % · 78 MB / 186 MB · 12 MB/s` },
];

const meta = {
    title: "InterCom/UpdateStatusView",
    component: Wrapper,
    tags: ["autodocs"],
    args: {
        phase: "downloading",
        latestVersion: VERSION,
        download: { done: 78_000_000, total: 186_000_000, bytesPerSecond: 12_000_000 },
        log: steps,
        expanded: false,
        onToggleDetails: fn(),
        onLater: fn(),
        onRestart: fn(),
        onRetry: fn(),
        onOpenReleasePage: fn(),
        onShowNotes: fn(),
    },
} satisfies Meta<typeof Wrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Downloading: Story = {};

export const DownloadingWithSteps: Story = { args: { expanded: true } };

export const Idle: Story = { args: { phase: "idle", latestVersion: undefined, download: undefined, log: [] } };

export const Checking: Story = {
    args: { phase: "checking", latestVersion: undefined, download: undefined, log: steps.slice(0, 1) },
};

export const Verifying: Story = { args: { phase: "verifying", download: undefined } };

export const Unpacking: Story = { args: { phase: "unpacking", download: undefined } };

export const Ready: Story = {
    args: {
        phase: "ready",
        download: undefined,
        summary: "Attachments wait above the composer: paste, drop or add, keep typing, and Enter sends them all.",
        log: [...steps, { time: "14:02:31", text: `${VERSION} is ready: restart to update` }],
    },
};

export const Installing: Story = { args: { phase: "installing", download: undefined } };

export const Manual: Story = { args: { phase: "manual", download: undefined } };

export const Failed: Story = {
    args: {
        phase: "error",
        download: undefined,
        expanded: true,
        log: [...steps, { time: "14:02:25", text: "Error: Checksum mismatch for the download" }],
    },
};

/** The card at the widths a room list gives it, on the room list's own surface in Lattice Dark. */
const AtWidths = ({
    onToggleDetails,
    onLater,
    onRestart,
    onRetry,
    onOpenReleasePage,
    onShowNotes,
    ...rest
}: Props): JSX.Element => {
    const vm = useMockedViewModel(rest, {
        onToggleDetails,
        onLater,
        onRestart,
        onRetry,
        onOpenReleasePage,
        onShowNotes,
    });
    return (
        <div
            style={
                {
                    "display": "flex",
                    "alignItems": "flex-start",
                    "gap": 16,
                    "padding": 16,
                    "backgroundColor": "#101013",
                    "--roomlist-background-color": "#101013",
                    "--ic-separator-color": "#202025",
                } as React.CSSProperties
            }
        >
            {[220, 260, 300, 400].map((width) => (
                <div key={width} style={{ width, flex: "none", border: "1px dashed #2a2a30" }}>
                    <UpdateStatusView vm={vm} />
                </div>
            ))}
        </div>
    );
};

const atWidths = { render: (args: Props) => <AtWidths {...args} />, globals: { theme: "dark" } };
const notes = "Opening a menu or dialog of the call keeps its layout: the same tiles in the same places.";

export const ReadyAtWidths: Story = {
    ...atWidths,
    args: { phase: "ready", latestVersion: "1.12.35-intercom.16", download: undefined, summary: notes },
};

export const DownloadingAtWidths: Story = { ...atWidths, args: { latestVersion: "1.12.35-intercom.16" } };

export const FailedAtWidths: Story = {
    ...atWidths,
    args: { phase: "error", latestVersion: "1.12.35-intercom.16", download: undefined },
};

export const ManualAtWidths: Story = {
    ...atWidths,
    args: { phase: "manual", latestVersion: "1.12.35-intercom.16", download: undefined, summary: notes },
};

export const FailedExpandedAtWidths: Story = {
    ...atWidths,
    args: {
        phase: "error",
        latestVersion: "1.12.35-intercom.16",
        download: undefined,
        expanded: true,
        log: [...steps, { time: "14:02:25", text: "Error: Checksum mismatch for the download" }],
    },
};

/** An offered update whose notes could not be read: "What's new ›" alone. */
export const ReadyWithoutNotes: Story = { args: { phase: "ready", download: undefined } };
