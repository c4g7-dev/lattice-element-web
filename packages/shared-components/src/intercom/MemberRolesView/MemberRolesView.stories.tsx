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
    MemberRoleChipsView,
    MemberRolesContextMenu,
    MemberRolesView,
    type MemberRolesViewActions,
    type MemberRolesViewSnapshot,
} from "./MemberRolesView";
import { useMockedViewModel } from "../../core/viewmodel";

type Props = MemberRolesViewSnapshot & MemberRolesViewActions & { part: "section" | "chips" | "menu" };

const red = { dark: "#e5484d", light: "#e5484d" };
const green = { dark: "#2d9d66", light: "#2d9d66" };
const blue = { dark: "#6875f5", light: "#6875f5" };

const Wrapper = ({ setRole, part, ...rest }: Props): JSX.Element => {
    const vm = useMockedViewModel(rest, { setRole });
    if (part === "chips") return <MemberRoleChipsView vm={vm} />;
    if (part === "menu") {
        return (
            <MemberRolesContextMenu vm={vm}>
                <div style={{ padding: 12, border: "1px dashed var(--cpd-color-border-interactive-secondary)" }}>
                    Ada Lovelace (right-click)
                </div>
            </MemberRolesContextMenu>
        );
    }
    return <MemberRolesView vm={vm} />;
};

const meta = {
    title: "InterCom/Roles/MemberRolesView",
    component: Wrapper,
    tags: ["autodocs"],
    args: {
        part: "section",
        memberName: "Ada Lovelace",
        chips: [
            { id: "mod", name: "Moderator", colour: green },
            { id: "reg", name: "Regulars", colour: blue },
        ],
        canAssign: true,
        options: [
            { id: "admin", name: "Admin", colour: red, assigned: false, pending: false },
            { id: "mod", name: "Moderator", colour: green, assigned: true, pending: false },
            { id: "reg", name: "Regulars", colour: blue, assigned: true, pending: false },
            { id: "bots", name: "Bots", assigned: false, pending: false },
        ],
        failed: false,
        setRole: fn(),
    },
} satisfies Meta<typeof Wrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Roles section of a member's info panel. */
export const Checkboxes: Story = {};

/** A change on its way to the server. */
export const Pending: Story = {
    args: {
        options: [
            { id: "admin", name: "Admin", colour: red, assigned: true, pending: true },
            { id: "mod", name: "Moderator", colour: green, assigned: true, pending: false },
        ],
    },
};

export const Failed: Story = { args: { failed: true } };

/** Nothing for a user who may not give roles. */
export const CannotAssign: Story = { args: { canAssign: false, options: [] } };

/** The chips under the member's name. */
export const Chips: Story = { args: { part: "chips" } };

/** The context menu of the member's row in the member list. */
export const ContextMenu: Story = { args: { part: "menu" } };
