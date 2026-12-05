/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import { fn } from "storybook/test";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { WhatsNewView, type WhatsNewViewActions, type WhatsNewViewSnapshot } from "./WhatsNewView";
import { useMockedViewModel } from "../../core/viewmodel";
import picture from "../../../static/wideImage.png";

type Props = WhatsNewViewSnapshot & WhatsNewViewActions;

/** The dialog's frame: its surface, a hairline and the rounded corners */
const Wrapper = ({ onToggleEarlier, onDismiss, ...snapshot }: Props): JSX.Element => {
    const vm = useMockedViewModel(snapshot, { onToggleEarlier, onDismiss });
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
            <WhatsNewView vm={vm} />
        </div>
    );
};

const VERSION = "1.12.36-intercom.20";
const PREVIOUS = "1.12.36-intercom.19";

const meta = {
    title: "InterCom/WhatsNewView",
    component: Wrapper,
    tags: ["autodocs"],
    args: {
        version: VERSION,
        date: "5 December 2026",
        picture: { src: picture, alt: "A view of the hills" },
        sections: [
            {
                category: "new",
                items: [
                    {
                        title: "Roles with colours",
                        text: [{ text: "Names take the colour of a member's highest role." }],
                    },
                    {
                        title: "Roles in the member list",
                        text: [{ text: "Admins and moderators get groups of their own." }],
                    },
                ],
            },
            {
                category: "improved",
                items: [
                    {
                        title: "What's new looks new",
                        text: [{ text: "A picture, short highlights, and the long notes one click away." }],
                    },
                ],
            },
            {
                category: "fixed",
                items: [
                    {
                        title: "The tray at login",
                        text: [{ text: "Lattice no longer opens its window after an update." }],
                    },
                ],
            },
        ],
        earlier: [
            {
                version: PREVIOUS,
                expanded: false,
                sections: [
                    {
                        category: "changes",
                        items: [
                            {
                                title: "The server's budget for calls",
                                text: [
                                    { text: "Lattice Server publishes in its " },
                                    { text: ".well-known/matrix/client", code: true },
                                    { text: " how much it can send to calls." },
                                ],
                            },
                            { text: [{ text: "The attachment tray's tests run in Playwright." }] },
                        ],
                    },
                ],
            },
        ],
        releaseUrl: `https://github.com/c4g7-dev/InterCom/releases/tag/v${VERSION}`,
        onToggleEarlier: fn(),
        onDismiss: fn(),
    },
} satisfies Meta<typeof Wrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** A release without a bundled picture: an update not installed yet, or a build of its own */
export const WithoutPicture: Story = {
    args: { picture: undefined, date: undefined },
};

export const EarlierExpanded: Story = {
    args: {
        earlier: meta.args.earlier.map((release) => ({ ...release, expanded: true })),
    },
};

/** Notes without highlights: a lead and a sentence of each bullet, under one heading */
export const OlderNotes: Story = {
    args: {
        picture: undefined,
        sections: meta.args.earlier[0].sections,
        earlier: [],
    },
};

/** Notes that give nothing to list */
export const Nothing: Story = {
    args: { picture: undefined, sections: [], earlier: [] },
};
