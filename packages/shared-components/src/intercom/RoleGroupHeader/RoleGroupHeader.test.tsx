/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { render, screen } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import { describe, expect, it } from "vitest";

import * as stories from "./RoleGroupHeader.stories";

const { Role, Rest } = composeStories(stories);

describe("RoleGroupHeader", () => {
    it("names the role and counts its members", () => {
        render(<Role />);
        expect(screen.getByText("Moderator — 3")).toBeInTheDocument();
    });

    it("counts the members without a role displayed separately", () => {
        render(<Rest />);
        expect(screen.getByText("Members — 12")).toBeInTheDocument();
    });
});
