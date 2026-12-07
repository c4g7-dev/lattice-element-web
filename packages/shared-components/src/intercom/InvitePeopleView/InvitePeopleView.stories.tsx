/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import { fn } from "storybook/test";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { InvitePeopleView, type InvitePeopleViewActions, type InvitePeopleViewSnapshot } from "./InvitePeopleView";
import { useMockedViewModel } from "../../core/viewmodel";

type Props = InvitePeopleViewSnapshot & InvitePeopleViewActions;

const Wrapper = ({
    onSearch,
    onCopy,
    onCopyAddress,
    onEdit,
    onCancelEdit,
    onExpiryChange,
    onMaxUsesChange,
    onGenerate,
    onTurnOn,
    onAddressLocalpartChange,
    onCreateAddress,
    onRetry,
    ...rest
}: Props): JSX.Element => {
    const vm = useMockedViewModel(rest, {
        onSearch,
        onCopy,
        onCopyAddress,
        onEdit,
        onCancelEdit,
        onExpiryChange,
        onMaxUsesChange,
        onGenerate,
        onTurnOn,
        onAddressLocalpartChange,
        onCreateAddress,
        onRetry,
    });
    return (
        <div style={{ width: 440 }}>
            <InvitePeopleView vm={vm} />
        </div>
    );
};

const meta = {
    title: "InterCom/InvitePeopleView",
    component: Wrapper,
    tags: ["autodocs"],
    args: {
        spaceName: "Harbour Club",
        canInviteByName: true,
        mode: "link",
        link: {
            url: "https://matrix.example.org/invite/Ab3dE9xY",
            remaining: { unit: "days", count: 7 },
            maxUses: null,
        },
        linkBusy: false,
        copied: false,
        editing: false,
        expiresInS: 604800,
        maxUses: 0,
        addressLink: undefined,
        addressCopied: false,
        addressLocalpart: "harbour-club",
        serverName: "example.org",
        canCreateAddress: true,
        working: false,
        error: undefined,
        onSearch: fn(),
        onCopy: fn(),
        onCopyAddress: fn(),
        onEdit: fn(),
        onCancelEdit: fn(),
        onExpiryChange: fn(),
        onMaxUsesChange: fn(),
        onGenerate: fn(),
        onTurnOn: fn(),
        onAddressLocalpartChange: fn(),
        onCreateAddress: fn(),
        onRetry: fn(),
    },
} satisfies Meta<typeof Wrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Link: Story = {};

export const LinkWithUsesAndAddress: Story = {
    args: {
        link: {
            url: "https://matrix.example.org/invite/Ab3dE9xY",
            remaining: { unit: "hours", count: 12 },
            maxUses: 10,
        },
        addressLink: "https://matrix.to/#/#harbour:example.org",
    },
};

export const Copied: Story = { args: { copied: true } };

export const Editing: Story = { args: { editing: true, expiresInS: 86400, maxUses: 10 } };

export const Loading: Story = { args: { mode: "loading", link: undefined } };

export const TurnOn: Story = { args: { mode: "turn_on", link: undefined } };

export const TurningOn: Story = { args: { mode: "turn_on", link: undefined, working: true } };

export const AskAdmin: Story = { args: { mode: "ask_admin", link: undefined, canInviteByName: false } };

export const Address: Story = {
    args: { mode: "address", link: undefined, addressLink: "https://matrix.to/#/#harbour:example.org" },
};

export const CreateAddress: Story = { args: { mode: "create_address", link: undefined } };

export const NoAddressAskAdmin: Story = {
    args: { mode: "create_address", link: undefined, canCreateAddress: false, canInviteByName: false },
};

export const Private: Story = { args: { mode: "private", link: undefined } };

export const Failed: Story = { args: { mode: "failed", link: undefined, error: "unreachable" } };
