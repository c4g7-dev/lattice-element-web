/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { render, screen, within } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import * as stories from "./MemberRolesView.stories";
import {
    MemberRolesContextMenu,
    MemberRolesView,
    type MemberRolesViewActions,
    type MemberRolesViewSnapshot,
} from "./MemberRolesView";
import { MockViewModel } from "../../core/viewmodel/MockViewModel";

const { Checkboxes, Pending, Failed, CannotAssign, Chips } = composeStories(stories);

class TestViewModel extends MockViewModel<MemberRolesViewSnapshot> implements MemberRolesViewActions {
    public setRole = vi.fn();
}

const snapshot: MemberRolesViewSnapshot = {
    memberName: "Ada Lovelace",
    chips: [{ id: "mod", name: "Moderator" }],
    canAssign: true,
    options: [
        { id: "admin", name: "Admin", assigned: false, pending: false },
        { id: "mod", name: "Moderator", assigned: true, pending: false },
    ],
    failed: false,
};

describe("MemberRolesView", () => {
    it("has a checkbox per role, checked for the member's roles", () => {
        render(<Checkboxes />);
        const section = screen.getByRole("region", { name: "Roles" });
        expect(within(section).getByRole("checkbox", { name: "Admin" })).not.toBeChecked();
        expect(within(section).getByRole("checkbox", { name: "Moderator" })).toBeChecked();
        expect(within(section).getByRole("checkbox", { name: "Regulars" })).toBeChecked();
        expect(within(section).getByRole("checkbox", { name: "Bots" })).not.toBeChecked();
    });

    it("gives a role and takes one away", async () => {
        const user = userEvent.setup();
        const vm = new TestViewModel(snapshot);
        render(<MemberRolesView vm={vm} />);
        await user.click(screen.getByRole("checkbox", { name: "Admin" }));
        expect(vm.setRole).toHaveBeenLastCalledWith("admin", true);
        await user.click(screen.getByRole("checkbox", { name: "Moderator" }));
        expect(vm.setRole).toHaveBeenLastCalledWith("mod", false);
    });

    it("holds a role whose change is on its way", () => {
        render(<Pending />);
        expect(screen.getByRole("checkbox", { name: "Admin" })).toBeDisabled();
        expect(screen.getByRole("checkbox", { name: "Admin" })).toBeChecked();
        expect(screen.getByRole("checkbox", { name: "Moderator" })).toBeEnabled();
    });

    it("says so where a change failed", () => {
        render(<Failed />);
        expect(screen.getByRole("alert")).toHaveTextContent("The role could not be changed. Try again.");
    });

    it("draws nothing for a user who may not give roles", () => {
        const { container } = render(<CannotAssign />);
        expect(container).toBeEmptyDOMElement();
    });

    it("shows the member's roles as chips", () => {
        render(<Chips />);
        expect(within(screen.getByRole("list", { name: "Roles" })).getAllByRole("listitem")).toHaveLength(2);
    });
});

describe("MemberRolesContextMenu", () => {
    it("offers the roles as checkbox items and stays open for more", async () => {
        const user = userEvent.setup();
        const vm = new TestViewModel(snapshot);
        render(
            <MemberRolesContextMenu vm={vm}>
                <div>Ada Lovelace</div>
            </MemberRolesContextMenu>,
        );
        await user.pointer({ target: screen.getByText("Ada Lovelace"), keys: "[MouseRight]" });
        const menu = await screen.findByRole("menu");
        const admin = within(menu).getByRole("menuitemcheckbox", { name: "Admin" });
        expect(admin).toHaveAttribute("aria-checked", "false");
        expect(within(menu).getByRole("menuitemcheckbox", { name: "Moderator" })).toHaveAttribute(
            "aria-checked",
            "true",
        );
        await user.click(admin);
        expect(vm.setRole).toHaveBeenCalledWith("admin", true);
        expect(screen.getByRole("menu")).toBeInTheDocument();
    });

    it("leaves the row as it is for a user who may not give roles", () => {
        const vm = new TestViewModel({ ...snapshot, canAssign: false, options: [] });
        const { container } = render(
            <MemberRolesContextMenu vm={vm}>
                <div>Ada Lovelace</div>
            </MemberRolesContextMenu>,
        );
        expect(container.innerHTML).toBe("<div>Ada Lovelace</div>");
    });
});
