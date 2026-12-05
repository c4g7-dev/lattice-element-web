/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import type { Meta, StoryObj } from "@storybook/react-vite";
import { RoleGroupHeader } from "./RoleGroupHeader";

const meta = {
    title: "InterCom/Roles/RoleGroupHeader",
    component: RoleGroupHeader,
    tags: ["autodocs"],
    args: { name: "Moderator", count: 3 },
} satisfies Meta<typeof RoleGroupHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Role: Story = {};

/** After the groups, the members without a role displayed separately. */
export const Rest: Story = { args: { name: undefined, count: 12 } };
