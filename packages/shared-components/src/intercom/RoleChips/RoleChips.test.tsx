/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { render, screen, within } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import { describe, expect, it } from "vitest";

import * as stories from "./RoleChips.stories";
import { RoleChips } from "./RoleChips";

const { Default, WithoutColour, AdjustedForTheme } = composeStories(stories);

describe("RoleChips", () => {
    it("shows the roles in the order given", () => {
        render(<Default />);
        const list = screen.getByRole("list", { name: "Roles" });
        expect(
            within(list)
                .getAllByRole("listitem")
                .map((item) => item.textContent),
        ).toEqual(["Admin", "Moderator", "Bots"]);
    });

    it("draws nothing for a member without roles", () => {
        const { container } = render(<RoleChips roles={[]} />);
        expect(container).toBeEmptyDOMElement();
    });

    it("gives a dot the colour of its role, and a grey one without", () => {
        render(<Default />);
        const [admin, , bots] = screen.getAllByRole("listitem");
        const adminDot = admin.firstElementChild as HTMLElement;
        expect(adminDot.style.getPropertyValue("--lattice-role-colour-dark")).toBe("#e5484d");
        expect(getComputedStyle(adminDot).backgroundColor).toBe("rgb(229, 72, 77)");
        // Without a colour of its own the dot is the grey of the theme's tertiary icons
        const botsDot = bots.firstElementChild as HTMLElement;
        expect(botsDot.style.getPropertyValue("--lattice-role-colour-dark")).toBe("");
        expect(botsDot.className).toMatch(/noColour/);
    });

    it("uses the shade of the theme the app is in", () => {
        render(<AdjustedForTheme />);
        const dot = screen.getByRole("listitem").firstElementChild as HTMLElement;
        expect(getComputedStyle(dot).backgroundColor).toBe("rgb(58, 47, 107)");
        document.body.classList.add("cpd-theme-dark");
        try {
            expect(getComputedStyle(dot).backgroundColor).toBe("rgb(106, 89, 184)");
        } finally {
            document.body.classList.remove("cpd-theme-dark");
        }
    });

    it("matches its snapshot", () => {
        const { container } = render(<WithoutColour />);
        expect(container).toMatchSnapshot();
    });
});
