/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventType } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

import { readHex, REORDER_DELAY_MS, RolesSettingsViewModel } from "./RolesSettingsViewModel";
import { RoleStore } from "../../intercom/roles/RoleStore";
import { ROLE_PALETTE, roleColourForThemes } from "../../intercom/roles/RoleColour";
import { flushRoleNotifications, ME, RolesTestClient } from "../../test/test-utils/roles";

const SPACE = "!space:example.org";
const ALICE = "@alice:example.org";
const BOB = "@bob:example.org";
const CAROL = "@carol:example.org";

const ROLES = {
    "org.example.top": 1,
    "roles": [
        { "id": "admin", "name": "Admin", "color": "#e5484d", "hoist": true, "org.example.icon": "crown" },
        { id: "mod", name: "Moderator", color: "#30a46c", hoist: true },
        { id: "bots", name: "Bots" },
    ],
};

/** The content of the last io.lattice.roles the view model sent. */
function lastRolesSent(client: RolesTestClient): unknown {
    const calls = client.sendStateEvent.mock.calls.filter((call) => call[1] === "io.lattice.roles");
    return calls[calls.length - 1]?.[2];
}

describe("RolesSettingsViewModel", () => {
    let client: RolesTestClient;
    let vm: RolesSettingsViewModel;

    beforeEach(() => {
        client = new RolesTestClient();
        client.addRoom(SPACE, { space: true });
        client.setState(SPACE, EventType.RoomPowerLevels, { users: { [ME]: 100 }, state_default: 50 });
        for (const [userId, name] of [
            [ALICE, "Alice"],
            [BOB, "Bob"],
            [CAROL, "Carol"],
        ]) {
            client.setState(
                SPACE,
                EventType.RoomMember,
                { membership: KnownMembership.Join, displayname: name },
                userId,
            );
        }
        client.setState(SPACE, "io.lattice.roles", ROLES);
        client.setState(SPACE, "io.lattice.member_roles", { roles: ["admin", "mod"] }, `_${ALICE}`);
        client.setState(SPACE, "io.lattice.member_roles", { roles: ["mod"] }, `_${BOB}`);
        vm = new RolesSettingsViewModel({ client: client.asClient, roomId: SPACE });
    });

    afterEach(() => {
        vm.dispose();
        RoleStore.forClient(client.asClient).destroy();
        vi.useRealTimers();
    });

    it("lists the roles in rank order with their colour, display and members", () => {
        const { roles, canAssign, palette } = vm.getSnapshot();
        expect(roles).toEqual([
            { id: "admin", name: "Admin", colour: { dark: "#e5484d", light: "#e5484d" }, hoist: true, memberCount: 1 },
            { id: "mod", name: "Moderator", colour: roleColourForThemes("#30a46c"), hoist: true, memberCount: 2 },
            { id: "bots", name: "Bots", colour: undefined, hoist: false, memberCount: 0 },
        ]);
        expect(canAssign).toBe(true);
        expect(palette).toEqual(ROLE_PALETTE);
    });

    it("does not count members who left", () => {
        client.setState(SPACE, EventType.RoomMember, { membership: KnownMembership.Leave }, BOB);
        expect(vm.getSnapshot().roles[1].memberCount).toBe(1);
    });

    it("creates a role at the lowest rank, keeping what it does not know", async () => {
        vm.createRole();
        vm.setName("  Regulars ");
        vm.setColour("#6875F5");
        vm.setHoist(true);
        expect(vm.getSnapshot().editor).toMatchObject({
            name: "  Regulars ",
            colour: "#6875f5",
            customHex: "#6875f5",
            hoist: true,
            canSave: true,
        });
        vm.saveRole();
        const sent = lastRolesSent(client) as { roles: { id: string }[] };
        expect(sent).toStrictEqual({
            "org.example.top": 1,
            "roles": [
                { "id": "admin", "name": "Admin", "color": "#e5484d", "hoist": true, "org.example.icon": "crown" },
                { id: "mod", name: "Moderator", color: "#30a46c", hoist: true },
                { id: "bots", name: "Bots", hoist: false },
                { id: sent.roles[3].id, name: "Regulars", color: "#6875f5", hoist: true },
            ],
        });
        expect(sent.roles[3].id).toMatch(/^[a-z0-9]{8}$/);
        await flushRoleNotifications();
        // The new role stays open as itself, for its members
        await vi.waitFor(() => expect(vm.getSnapshot().editor?.roleId).toBe(sent.roles[3].id));
    });

    it("edits a role, keeping its id, rank and unknown fields", async () => {
        vm.editRole("admin");
        expect(vm.getSnapshot().editor).toMatchObject({
            roleId: "admin",
            name: "Admin",
            colour: "#e5484d",
            hoist: true,
        });
        vm.setName("Owners");
        vm.setColour(undefined);
        vm.saveRole();
        expect((lastRolesSent(client) as { roles: unknown[] }).roles[0]).toStrictEqual({
            "id": "admin",
            "name": "Owners",
            "hoist": true,
            "org.example.icon": "crown",
        });
        await vi.waitFor(() => expect(vm.getSnapshot().editor).toBeUndefined());
        expect(vm.getSnapshot().roles[0].name).toBe("Owners");
    });

    it("checks the name and the colour of one's own", () => {
        vm.createRole();
        expect(vm.getSnapshot().editor).toMatchObject({ nameProblem: undefined, canSave: false });
        vm.saveRole();
        expect(vm.getSnapshot().editor?.nameProblem).toBe("empty");
        expect(client.sendStateEvent).not.toHaveBeenCalledWith(SPACE, "io.lattice.roles", expect.anything(), "");

        vm.setName("n".repeat(33));
        expect(vm.getSnapshot().editor?.nameProblem).toBe("too_long");
        vm.setName("Fine");
        vm.setCustomHex("#12");
        expect(vm.getSnapshot().editor).toMatchObject({ customHexInvalid: true, canSave: false });
        vm.setCustomHex("A1B2C3");
        expect(vm.getSnapshot().editor).toMatchObject({ customHexInvalid: false, colour: "#a1b2c3", canSave: true });
        vm.setCustomHex("");
        expect(vm.getSnapshot().editor?.colour).toBeUndefined();
    });

    it("shows a role separately or not from the list", () => {
        vm.setRoleHoist("bots", true);
        expect((lastRolesSent(client) as { roles: unknown[] }).roles[2]).toStrictEqual({
            id: "bots",
            name: "Bots",
            hoist: true,
        });
    });

    it("sends a run of moves once, as the order it ends in, and shows it at once", async () => {
        vi.useFakeTimers();
        vm.moveRole("bots", 1);
        vm.moveRole("bots", 0);
        expect(vm.getSnapshot().roles.map((r) => r.id)).toEqual(["bots", "admin", "mod"]);
        expect(lastRolesSent(client)).toBeUndefined();
        await vi.advanceTimersByTimeAsync(REORDER_DELAY_MS);
        expect(client.sendStateEvent.mock.calls.filter((c) => c[1] === "io.lattice.roles")).toHaveLength(1);
        expect((lastRolesSent(client) as { roles: { id: string }[] }).roles.map((r) => r.id)).toEqual([
            "bots",
            "admin",
            "mod",
        ]);
        await vi.advanceTimersByTimeAsync(0);
        expect(vm.getSnapshot().roles.map((r) => r.id)).toEqual(["bots", "admin", "mod"]);
    });

    it("deletes a role after asking, leaving its assignments alone", async () => {
        vm.askDeleteRole("mod");
        expect(vm.getSnapshot().deleting).toEqual({ id: "mod", name: "Moderator", memberCount: 2 });
        vm.cancelDeleteRole();
        expect(vm.getSnapshot().deleting).toBeUndefined();
        expect(lastRolesSent(client)).toBeUndefined();

        vm.askDeleteRole("mod");
        vm.confirmDeleteRole();
        expect((lastRolesSent(client) as { roles: { id: string }[] }).roles.map((r) => r.id)).toEqual([
            "admin",
            "bots",
        ]);
        expect(client.sendStateEvent.mock.calls.some((c) => c[1] === "io.lattice.member_roles")).toBe(false);
    });

    it("lists the members of a role and finds members to add", () => {
        vm.editRole("admin");
        expect(vm.getSnapshot().editor?.members.map((m) => m.userId)).toEqual([ALICE]);
        vm.setMemberSearch("BO");
        expect(vm.getSnapshot().editor?.candidates.map((m) => m.name)).toEqual(["Bob"]);
        // Not Alice, who has it already
        vm.setMemberSearch("ali");
        expect(vm.getSnapshot().editor?.candidates).toEqual([]);
        vm.setMemberSearch("carol:example");
        expect(vm.getSnapshot().editor?.candidates.map((m) => m.userId)).toEqual([CAROL]);
    });

    it("gives the role to a member and takes it away", async () => {
        vm.editRole("admin");
        vm.addMember(CAROL);
        expect(client.sendStateEvent).toHaveBeenLastCalledWith(
            SPACE,
            "io.lattice.member_roles",
            { roles: ["admin"] },
            `_${CAROL}`,
        );
        expect(vm.getSnapshot().editor?.members.map((m) => m.userId)).toEqual([ALICE, CAROL]);

        vm.removeMember(ALICE);
        expect(client.sendStateEvent).toHaveBeenLastCalledWith(
            SPACE,
            "io.lattice.member_roles",
            { roles: ["mod"] },
            `_${ALICE}`,
        );
        await flushRoleNotifications();
        await vi.waitFor(() => expect(vm.getSnapshot().editor?.members.map((m) => m.userId)).toEqual([CAROL]));
    });

    it("says so where saving fails, and shows the roles as they are", async () => {
        client.sendStateEvent.mockRejectedValueOnce(new Error("M_FORBIDDEN"));
        vm.askDeleteRole("admin");
        vm.confirmDeleteRole();
        expect(vm.getSnapshot().roles.map((r) => r.id)).toEqual(["mod", "bots"]);
        await vi.waitFor(() => expect(vm.getSnapshot().failed).toBe(true));
        expect(vm.getSnapshot().roles.map((r) => r.id)).toEqual(["admin", "mod", "bots"]);
    });

    it("follows a change made elsewhere", async () => {
        client.setState(SPACE, "io.lattice.roles", { roles: [{ id: "x", name: "X" }] });
        await flushRoleNotifications();
        expect(vm.getSnapshot().roles.map((r) => r.id)).toEqual(["x"]);
    });
});

describe("readHex", () => {
    it.each([
        ["#6875f5", "#6875f5"],
        ["#6875F5", "#6875f5"],
        ["6875f5", "#6875f5"],
        [" #6875f5 ", "#6875f5"],
        ["#6875f", null],
        ["red", null],
        ["", null],
    ])("reads %s as %s", (text, hex) => {
        expect(readHex(text)).toBe(hex);
    });
});
