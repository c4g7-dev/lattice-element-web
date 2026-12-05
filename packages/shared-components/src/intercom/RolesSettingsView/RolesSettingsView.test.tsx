/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { fireEvent, render, screen, within } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import * as stories from "./RolesSettingsView.stories";
import { RolesSettingsView, type RolesSettingsViewActions, type RolesSettingsViewSnapshot } from "./RolesSettingsView";
import { MockViewModel } from "../../core/viewmodel/MockViewModel";

const { List, Empty, Deleting, SaveFailed, NewRole, EditRole, AddMembers, CustomColourInvalid, CannotAssign } =
    composeStories(stories);

class TestViewModel extends MockViewModel<RolesSettingsViewSnapshot> implements RolesSettingsViewActions {
    public createRole = vi.fn();
    public editRole = vi.fn();
    public closeEditor = vi.fn();
    public setName = vi.fn();
    public setColour = vi.fn();
    public setCustomHex = vi.fn();
    public setHoist = vi.fn();
    public saveRole = vi.fn();
    public setRoleHoist = vi.fn();
    public moveRole = vi.fn();
    public askDeleteRole = vi.fn();
    public confirmDeleteRole = vi.fn();
    public cancelDeleteRole = vi.fn();
    public setMemberSearch = vi.fn();
    public addMember = vi.fn();
    public removeMember = vi.fn();
}

/** The snapshot of a story, for a view model whose actions can be watched. */
function vmOf(story: { args: Partial<RolesSettingsViewSnapshot> }): TestViewModel {
    const { roles, canAssign, palette, busy, failed, editor, deleting } = story.args as RolesSettingsViewSnapshot;
    return new TestViewModel({ roles, canAssign, palette, busy, failed, editor, deleting });
}

const rows = (): HTMLElement[] => within(screen.getByRole("list", { name: "Roles" })).getAllByRole("listitem");

describe("RolesSettingsView: the list", () => {
    it("lists the roles in rank order with their display and member count", () => {
        render(<List />);
        expect(rows().map((row) => within(row).getAllByRole("button")[1].textContent)).toEqual([
            "Admin",
            "Moderator",
            "Regulars",
            "Bots",
        ]);
        const regulars = rows()[2];
        expect(within(regulars).getByRole("checkbox", { name: "Display separately" })).not.toBeChecked();
        expect(within(regulars).getByText("14 members")).toBeInTheDocument();
        expect(within(rows()[0]).getByText("1 member")).toBeInTheDocument();
        expect(within(rows()[0]).getByRole("checkbox", { name: "Display separately" })).toBeChecked();
    });

    it("draws a role's name in its colour", () => {
        render(<List />);
        const admin = within(rows()[0]).getByRole("button", { name: "Admin" });
        expect(getComputedStyle(admin).color).toBe("rgb(229, 72, 77)");
    });

    it("asks to create a role, edit one, display one separately and delete one", async () => {
        const user = userEvent.setup();
        const vm = vmOf(List);
        render(<RolesSettingsView vm={vm} />);
        await user.click(screen.getByRole("button", { name: "Create role" }));
        expect(vm.createRole).toHaveBeenCalled();
        await user.click(screen.getByRole("button", { name: "Regulars" }));
        expect(vm.editRole).toHaveBeenLastCalledWith("reg");
        await user.click(screen.getByRole("button", { name: "Edit Bots" }));
        expect(vm.editRole).toHaveBeenLastCalledWith("bots");
        await user.click(within(rows()[2]).getByRole("checkbox", { name: "Display separately" }));
        expect(vm.setRoleHoist).toHaveBeenCalledWith("reg", true);
        await user.click(screen.getByRole("button", { name: "Delete Moderator" }));
        expect(vm.askDeleteRole).toHaveBeenCalledWith("mod");
    });

    it("moves a role with the arrow keys on its handle", async () => {
        const user = userEvent.setup();
        const vm = vmOf(List);
        render(<RolesSettingsView vm={vm} />);
        screen.getByRole("button", { name: "Move Moderator with the up and down arrow keys" }).focus();
        await user.keyboard("{ArrowUp}");
        expect(vm.moveRole).toHaveBeenLastCalledWith("mod", 0);
        await user.keyboard("{ArrowDown}");
        expect(vm.moveRole).toHaveBeenLastCalledWith("mod", 2);

        // Not past either end
        vm.moveRole.mockClear();
        screen.getByRole("button", { name: "Move Admin with the up and down arrow keys" }).focus();
        await user.keyboard("{ArrowUp}");
        screen.getByRole("button", { name: "Move Bots with the up and down arrow keys" }).focus();
        await user.keyboard("{ArrowDown}");
        expect(vm.moveRole).not.toHaveBeenCalled();
    });

    it("moves a role dragged onto another", () => {
        const vm = vmOf(List);
        render(<RolesSettingsView vm={vm} />);
        const [admin, , regulars, bots] = rows();
        const dataTransfer = new DataTransfer();

        fireEvent.dragStart(bots, { dataTransfer });
        // Onto the top half of Admin: before it
        const box = admin.getBoundingClientRect();
        fireEvent.dragOver(admin, { dataTransfer, clientY: box.top + 1 });
        fireEvent.drop(admin, { dataTransfer });
        expect(vm.moveRole).toHaveBeenLastCalledWith("bots", 0);

        // Admin onto the bottom half of Regulars: after it
        fireEvent.dragStart(admin, { dataTransfer });
        const regularsBox = regulars.getBoundingClientRect();
        fireEvent.dragOver(regulars, { dataTransfer, clientY: regularsBox.bottom - 1 });
        fireEvent.drop(regulars, { dataTransfer });
        expect(vm.moveRole).toHaveBeenLastCalledWith("admin", 2);
    });

    it("says there are no roles yet", () => {
        render(<Empty />);
        expect(screen.getByText("No roles yet. Create one to give members a colour.")).toBeInTheDocument();
        expect(screen.queryByRole("list")).toBeNull();
    });

    it("asks before a role is deleted", async () => {
        const user = userEvent.setup();
        const vm = vmOf(Deleting);
        render(<RolesSettingsView vm={vm} />);
        const dialog = within(rows()[1]).getByRole("alertdialog", { name: "Delete role" });
        expect(dialog.textContent).toContain("Delete the role Moderator?");
        expect(dialog.textContent).toContain("2 members have this role. Deleting it cannot be undone.");
        await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
        expect(vm.cancelDeleteRole).toHaveBeenCalled();
        await user.click(within(dialog).getByRole("button", { name: "Delete role" }));
        expect(vm.confirmDeleteRole).toHaveBeenCalled();
    });

    it("says so where saving failed", () => {
        render(<SaveFailed />);
        expect(screen.getByRole("alert")).toHaveTextContent("The roles could not be saved. Try again.");
    });
});

describe("RolesSettingsView: the editor", () => {
    it("makes a new role with a name, a colour and its display", async () => {
        const user = userEvent.setup();
        const vm = vmOf(NewRole);
        render(<RolesSettingsView vm={vm} />);
        expect(screen.getByRole("heading", { name: "New role" })).toBeInTheDocument();
        const name = screen.getByRole("textbox", { name: "Name" });
        expect(name).toHaveAccessibleDescription("Give the role a name.");
        await user.type(name, "R");
        expect(vm.setName).toHaveBeenLastCalledWith("R");

        const colours = screen.getByRole("group", { name: "Colour" });
        expect(within(colours).getByRole("button", { name: "No colour" })).toHaveAttribute("aria-pressed", "true");
        await user.click(within(colours).getByRole("button", { name: "#6875f5" }));
        expect(vm.setColour).toHaveBeenLastCalledWith("#6875f5");
        await user.click(within(colours).getByRole("button", { name: "No colour" }));
        expect(vm.setColour).toHaveBeenLastCalledWith(undefined);
        await user.type(screen.getByRole("textbox", { name: "Custom colour" }), "#");
        expect(vm.setCustomHex).toHaveBeenLastCalledWith("#");

        await user.click(screen.getByRole("switch", { name: "Display separately" }));
        expect(vm.setHoist).toHaveBeenCalledWith(true);

        // Nobody to give a role that does not exist yet, and nothing to delete
        expect(screen.queryByRole("heading", { name: /Members/ })).toBeNull();
        expect(screen.queryByRole("button", { name: "Delete role" })).toBeNull();
        expect(screen.getByRole("button", { name: "Create role" })).toBeDisabled();
    });

    it("saves with the button and with Enter, and goes back", async () => {
        const user = userEvent.setup();
        const vm = vmOf(EditRole);
        render(<RolesSettingsView vm={vm} />);
        expect(screen.getByRole("heading", { name: "Edit role" })).toBeInTheDocument();
        expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Moderator");
        expect(screen.getByRole("button", { name: "#2d9d66" })).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByRole("switch", { name: "Display separately" })).toBeChecked();

        await user.click(screen.getByRole("button", { name: "Save" }));
        expect(vm.saveRole).toHaveBeenCalledTimes(1);
        await user.type(screen.getByRole("textbox", { name: "Name" }), "{Enter}");
        expect(vm.saveRole).toHaveBeenCalledTimes(2);
        await user.click(screen.getByRole("button", { name: "Cancel" }));
        expect(vm.closeEditor).toHaveBeenCalledTimes(1);
        await user.click(screen.getByRole("button", { name: "Roles" }));
        expect(vm.closeEditor).toHaveBeenCalledTimes(2);
        await user.click(screen.getByRole("button", { name: "Delete role" }));
        expect(vm.askDeleteRole).toHaveBeenCalledWith("mod");
    });

    it("says a colour of one's own is not one", () => {
        render(<CustomColourInvalid />);
        expect(screen.getByRole("textbox", { name: "Custom colour" })).toHaveAccessibleDescription(
            "Use a colour like #6875f5.",
        );
        expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    });

    it("lists the role's members and takes the role from one", async () => {
        const user = userEvent.setup();
        const vm = vmOf(EditRole);
        render(<RolesSettingsView vm={vm} />);
        const members = screen.getByRole("region", { name: "Members — 2" });
        expect(within(members).getByText("Ada Lovelace")).toBeInTheDocument();
        expect(within(members).getByText("@grace:example.org")).toBeInTheDocument();
        await user.click(within(members).getByRole("button", { name: "Take the role from Grace Hopper" }));
        expect(vm.removeMember).toHaveBeenCalledWith("@grace:example.org");
    });

    it("finds members and gives them the role", async () => {
        const user = userEvent.setup();
        const vm = vmOf(AddMembers);
        render(<RolesSettingsView vm={vm} />);
        await user.type(screen.getByRole("searchbox"), "n");
        expect(vm.setMemberSearch).toHaveBeenLastCalledWith("lin");
        const found = screen.getByRole("list", { name: "Add members" });
        const lise = within(found).getAllByRole("listitem")[1];
        expect(lise.textContent).toContain("Lise Meitner");
        await user.click(within(lise).getByRole("button", { name: "Add" }));
        expect(vm.addMember).toHaveBeenCalledWith("@lise:example.org");
    });

    it("says where nobody is found", () => {
        const vm = vmOf(EditRole);
        vm.getSnapshot().editor!.memberSearch = "zz";
        render(<RolesSettingsView vm={vm} />);
        expect(screen.getByText("Nobody found.")).toBeInTheDocument();
    });

    it("shows members but no way to change them to a user who may not give roles", () => {
        render(<CannotAssign />);
        expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /Take the role/ })).toBeNull();
        expect(screen.queryByRole("searchbox")).toBeNull();
    });
});
