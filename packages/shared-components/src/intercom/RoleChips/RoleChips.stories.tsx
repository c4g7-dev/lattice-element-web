/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import type { Meta, StoryObj } from "@storybook/react-vite";
import { RoleChips } from "./RoleChips";

const meta = {
    title: "InterCom/Roles/RoleChips",
    component: RoleChips,
    tags: ["autodocs"],
    args: {
        roles: [
            { id: "admin", name: "Admin", colour: { dark: "#e5484d", light: "#e5484d" } },
            { id: "mod", name: "Moderator", colour: { dark: "#2d9d66", light: "#2d9d66" } },
            { id: "bots", name: "Bots" },
        ],
    },
} satisfies Meta<typeof RoleChips>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** A role without a colour has a grey dot. */
export const WithoutColour: Story = { args: { roles: [{ id: "reg", name: "Regulars" }] } };

/** A colour too dark for the dark theme is drawn in a lighter shade there. */
export const AdjustedForTheme: Story = {
    args: { roles: [{ id: "night", name: "Night shift", colour: { dark: "#6a59b8", light: "#3a2f6b" } }] },
};
