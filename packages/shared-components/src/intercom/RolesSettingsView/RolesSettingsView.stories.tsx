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
    type RoleEditorState,
    RolesSettingsView,
    type RolesSettingsViewActions,
    type RolesSettingsViewSnapshot,
} from "./RolesSettingsView";
import { useMockedViewModel } from "../../core/viewmodel";

type Props = RolesSettingsViewSnapshot & RolesSettingsViewActions;

const PALETTE = [
    "#e5484d",
    "#e0662c",
    "#b7791f",
    "#2d9d66",
    "#119c8c",
    "#0797b9",
    "#3b8af5",
    "#6875f5",
    "#8e4ec6",
    "#c44fc8",
    "#e93d82",
    "#868e96",
];

const shade = (hex: string): { dark: string; light: string } => ({ dark: hex, light: hex });

const Wrapper = ({
    createRole,
    editRole,
    closeEditor,
    setName,
    setColour,
    setCustomHex,
    setHoist,
    saveRole,
    setRoleHoist,
    moveRole,
    askDeleteRole,
    confirmDeleteRole,
    cancelDeleteRole,
    setMemberSearch,
    addMember,
    removeMember,
    ...rest
}: Props): JSX.Element => {
    const vm = useMockedViewModel(rest, {
        createRole,
        editRole,
        closeEditor,
        setName,
        setColour,
        setCustomHex,
        setHoist,
        saveRole,
        setRoleHoist,
        moveRole,
        askDeleteRole,
        confirmDeleteRole,
        cancelDeleteRole,
        setMemberSearch,
        addMember,
        removeMember,
    });
    return <RolesSettingsView vm={vm} />;
};

const editing: RoleEditorState = {
    roleId: "mod",
    name: "Moderator",
    colour: "#2d9d66",
    colourShown: shade("#2d9d66"),
    customHex: "#2d9d66",
    customHexInvalid: false,
    hoist: true,
    members: [
        { userId: "@ada:example.org", name: "Ada Lovelace" },
        { userId: "@grace:example.org", name: "Grace Hopper" },
    ],
    memberSearch: "",
    candidates: [],
    canSave: true,
};

const meta = {
    title: "InterCom/Roles/RolesSettingsView",
    component: Wrapper,
    tags: ["autodocs"],
    args: {
        roles: [
            { id: "admin", name: "Admin", colour: shade("#e5484d"), hoist: true, memberCount: 1 },
            { id: "mod", name: "Moderator", colour: shade("#2d9d66"), hoist: true, memberCount: 2 },
            { id: "reg", name: "Regulars", colour: shade("#6875f5"), hoist: false, memberCount: 14 },
            { id: "bots", name: "Bots", hoist: true, memberCount: 3 },
        ],
        canAssign: true,
        palette: PALETTE,
        busy: false,
        failed: false,
        createRole: fn(),
        editRole: fn(),
        closeEditor: fn(),
        setName: fn(),
        setColour: fn(),
        setCustomHex: fn(),
        setHoist: fn(),
        saveRole: fn(),
        setRoleHoist: fn(),
        moveRole: fn(),
        askDeleteRole: fn(),
        confirmDeleteRole: fn(),
        cancelDeleteRole: fn(),
        setMemberSearch: fn(),
        addMember: fn(),
        removeMember: fn(),
    },
} satisfies Meta<typeof Wrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The roles in rank order. */
export const List: Story = {};

export const Empty: Story = { args: { roles: [] } };

/** Asking before a role is deleted. */
export const Deleting: Story = { args: { deleting: { id: "mod", name: "Moderator", memberCount: 2 } } };

export const SaveFailed: Story = { args: { failed: true } };

/** A new role, its name not given yet. */
export const NewRole: Story = {
    args: {
        editor: {
            name: "",
            nameProblem: "empty",
            customHex: "",
            customHexInvalid: false,
            hoist: false,
            members: [],
            memberSearch: "",
            candidates: [],
            canSave: false,
        },
    },
};

/** A role with its members. */
export const EditRole: Story = { args: { editor: editing } };

/** Finding members to give the role. */
export const AddMembers: Story = {
    args: {
        editor: {
            ...editing,
            memberSearch: "li",
            candidates: [
                { userId: "@linus:example.org", name: "Linus Pauling" },
                { userId: "@lise:example.org", name: "Lise Meitner" },
            ],
        },
    },
};

/** A colour of one's own that is not a colour yet. */
export const CustomColourInvalid: Story = {
    args: {
        editor: {
            ...editing,
            colour: undefined,
            colourShown: undefined,
            customHex: "#12",
            customHexInvalid: true,
            canSave: false,
        },
    },
};

/** A user who may edit the roles but not give them. */
export const CannotAssign: Story = { args: { canAssign: false, editor: editing } };
