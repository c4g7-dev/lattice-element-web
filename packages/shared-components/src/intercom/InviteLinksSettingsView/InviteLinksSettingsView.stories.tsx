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
    InviteLinksSettingsView,
    type InviteLinksSettingsViewActions,
    type InviteLinksSettingsViewSnapshot,
} from "./InviteLinksSettingsView";
import { useMockedViewModel } from "../../core/viewmodel";

type Props = InviteLinksSettingsViewSnapshot & InviteLinksSettingsViewActions;

const Wrapper = ({ onRevoke, onTurnOn, onTurnOff, onRetry, ...rest }: Props): JSX.Element => {
    const vm = useMockedViewModel(rest, { onRevoke, onTurnOn, onTurnOff, onRetry });
    return (
        <div style={{ width: 640 }}>
            <InviteLinksSettingsView vm={vm} />
        </div>
    );
};

const meta = {
    title: "InterCom/InviteLinksSettingsView",
    component: Wrapper,
    tags: ["autodocs"],
    args: {
        status: "ready",
        links: [
            {
                code: "Ab3dE9xY",
                url: "https://matrix.example.org/invite/Ab3dE9xY",
                creator: "Ada Lovelace",
                uses: 3,
                maxUses: 10,
                remaining: { unit: "days", count: 6 },
                canRevoke: true,
                revoking: false,
            },
            {
                code: "Kp7wQm2R",
                url: "https://matrix.example.org/invite/Kp7wQm2R",
                creator: "Grace Hopper",
                uses: 12,
                maxUses: null,
                remaining: null,
                canRevoke: true,
                revoking: false,
            },
        ],
        canTurnOn: false,
        canTurnOff: true,
        working: false,
        error: undefined,
        onRevoke: fn(),
        onTurnOn: fn(),
        onTurnOff: fn(),
        onRetry: fn(),
    },
} satisfies Meta<typeof Wrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Links: Story = {};

export const Empty: Story = { args: { links: [] } };

export const Loading: Story = { args: { status: "loading", links: [] } };

export const Off: Story = { args: { status: "off", links: [], canTurnOn: true, canTurnOff: false } };

export const Failed: Story = { args: { status: "failed", links: [], error: "unreachable" } };
