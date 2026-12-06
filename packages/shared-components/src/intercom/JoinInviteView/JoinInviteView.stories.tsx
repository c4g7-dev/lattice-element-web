/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import { fn } from "storybook/test";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { JoinInviteView, type JoinInviteViewActions, type JoinInviteViewSnapshot } from "./JoinInviteView";
import { useMockedViewModel } from "../../core/viewmodel";

type Props = JoinInviteViewSnapshot & JoinInviteViewActions;

const Wrapper = ({ onValueChange, onJoin, ...rest }: Props): JSX.Element => {
    const vm = useMockedViewModel(rest, { onValueChange, onJoin });
    return (
        <div style={{ width: 440 }}>
            <JoinInviteView vm={vm} />
        </div>
    );
};

const LINK = "https://matrix.example.org/invite/Ab3dE9xY";

const meta = {
    title: "InterCom/JoinInviteView",
    component: Wrapper,
    tags: ["autodocs"],
    args: {
        value: LINK,
        status: "ready",
        preview: {
            name: "Harbour Club",
            topic: "Boats, knots and the Saturday sail.",
            memberCount: 12,
        },
        address: undefined,
        error: undefined,
        onValueChange: fn(),
        onJoin: fn(),
    },
} satisfies Meta<typeof Wrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Preview: Story = {};

export const Empty: Story = { args: { value: "", status: "empty", preview: undefined } };

export const NotALink: Story = { args: { value: "Ab3dE9xY", status: "not_a_link", preview: undefined } };

export const Loading: Story = { args: { status: "loading", preview: undefined } };

export const FromAnotherServer: Story = {
    args: { value: "https://lattice.example.net/invite/Ab3dE9xY", fromHost: "lattice.example.net" },
};

export const NoCount: Story = { args: { preview: { name: "#harbour:example.org", topic: null, memberCount: null } } };

export const Joining: Story = { args: { status: "joining" } };

export const Invalid: Story = { args: { status: "failed", error: "invalid", preview: undefined } };

export const Banned: Story = { args: { status: "failed", error: "banned" } };

export const Address: Story = {
    args: { value: "https://matrix.to/#/#harbour:example.org", preview: undefined, address: "#harbour:example.org" },
};
