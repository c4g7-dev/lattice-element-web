/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventType } from "matrix-js-sdk/src/matrix";

import { RoleStore } from "./RoleStore";
import { flushRoleNotifications, RolesTestClient } from "../../test/test-utils/roles";
import { roleColourForThemes } from "./RoleColour";

const SPACE = "!space:example.org";
const ROOM = "!room:example.org";
const ALICE = "@alice:example.org";
const BOB = "@bob:example.org";

const ROLES = {
    roles: [
        { id: "admin", name: "Admin", color: "#e5484d", hoist: true },
        { id: "mod", name: "Moderator", color: "#30a46c", hoist: true },
        { id: "bots", name: "Bots", hoist: true },
    ],
};

describe("RoleStore", () => {
    let client: RolesTestClient;
    let store: RoleStore;

    beforeEach(() => {
        client = new RolesTestClient();
        client.addRoom(SPACE, { space: true });
        client.addRoom(ROOM);
        client.setState(ROOM, EventType.SpaceParent, { via: ["example.org"], canonical: true }, SPACE);
        store = RoleStore.forClient(client.asClient);
    });

    afterEach(() => store.destroy());

    function assign(userId: string, roles: string[]): void {
        client.setState(SPACE, "io.lattice.member_roles", { roles }, `_${userId}`);
    }

    it("is one store per client", () => {
        expect(RoleStore.forClient(client.asClient)).toBe(store);
    });

    it("has nothing where no roles events exist", () => {
        expect(store.getAppliedRoles(ROOM)).toBeNull();
        expect(store.getMemberColour(ROOM, ALICE)).toBeNull();
        expect(store.getMemberRoles(ROOM, ALICE)).toEqual([]);
    });

    it("gives a member of a room in the space the colour of their highest coloured role", () => {
        client.setState(SPACE, "io.lattice.roles", ROLES);
        assign(ALICE, ["bots", "mod"]);
        expect(store.getAppliedRoles(ROOM)?.roomId).toBe(SPACE);
        expect(store.getMemberRoles(ROOM, ALICE).map((r) => r.id)).toEqual(["mod", "bots"]);
        expect(store.getMemberColour(ROOM, ALICE)).toBe(roleColourForThemes("#30a46c"));
        expect(store.getMemberColour(ROOM, BOB)).toBeNull();
    });

    it("gives the same object on every look, so views are not drawn again", () => {
        client.setState(SPACE, "io.lattice.roles", ROLES);
        assign(ALICE, ["admin"]);
        const first = store.getMemberColour(ROOM, ALICE);
        expect(store.getMemberColour(ROOM, ALICE)).toBe(first);
        expect(store.getAppliedRoles(ROOM)).toBe(store.getAppliedRoles(ROOM));
    });

    it("works out a room once until something it depends on changes", () => {
        const getRooms = vi.spyOn(client, "getRooms");
        store.getAppliedRoles(ROOM);
        store.getAppliedRoles(ROOM);
        store.getMemberColour(ROOM, ALICE);
        expect(getRooms).toHaveBeenCalledTimes(1);
    });

    it("follows a change of the roles", async () => {
        const listener = vi.fn();
        store.subscribe(ROOM, listener);
        expect(store.getMemberColour(ROOM, ALICE)).toBeNull();

        client.setState(SPACE, "io.lattice.roles", ROLES);
        assign(ALICE, ["admin"]);
        await flushRoleNotifications();
        // Both events of the one sync are told once
        expect(listener).toHaveBeenCalledTimes(1);
        expect(store.getMemberColour(ROOM, ALICE)?.dark).toBe("#e5484d");

        client.setState(SPACE, "io.lattice.roles", {
            roles: [{ id: "admin", name: "Admin", color: "#6875f5", hoist: true }],
        });
        await flushRoleNotifications();
        expect(listener).toHaveBeenCalledTimes(2);
        expect(store.getMemberColour(ROOM, ALICE)?.dark).toBe("#6875f5");
    });

    it("follows a change of a member's roles", async () => {
        client.setState(SPACE, "io.lattice.roles", ROLES);
        assign(ALICE, ["admin"]);
        const listener = vi.fn();
        store.subscribe(ROOM, listener);
        expect(store.getMemberColour(ROOM, ALICE)?.dark).toBe("#e5484d");

        assign(ALICE, []);
        await flushRoleNotifications();
        expect(listener).toHaveBeenCalledTimes(1);
        expect(store.getMemberColour(ROOM, ALICE)).toBeNull();
    });

    it("follows a change of the room's parents", async () => {
        client.addRoom("!other:example.org", { space: true });
        client.setState("!other:example.org", "io.lattice.roles", {
            roles: [{ id: "x", name: "X", color: "#6875f5" }],
        });
        client.setState(SPACE, "io.lattice.roles", ROLES);
        expect(store.getAppliedRoles(ROOM)?.roomId).toBe(SPACE);

        const listener = vi.fn();
        store.subscribe(ROOM, listener);
        client.setState(ROOM, EventType.SpaceParent, {}, SPACE);
        await flushRoleNotifications();
        expect(listener).toHaveBeenCalled();
        expect(store.getAppliedRoles(ROOM)).toBeNull();

        client.setState("!other:example.org", EventType.SpaceChild, { via: ["example.org"] }, ROOM);
        await flushRoleNotifications();
        expect(listener).toHaveBeenCalledTimes(2);
        expect(store.getAppliedRoles(ROOM)?.roomId).toBe("!other:example.org");
    });

    it("follows the user leaving a space", async () => {
        client.setState(SPACE, "io.lattice.roles", ROLES);
        expect(store.getAppliedRoles(ROOM)?.roomId).toBe(SPACE);
        const listener = vi.fn();
        store.subscribe(ROOM, listener);
        client.setMyMembership(SPACE, false);
        await flushRoleNotifications();
        expect(listener).toHaveBeenCalled();
        expect(store.getAppliedRoles(ROOM)).toBeNull();
    });

    it("tells the rooms that use a space of a change of its power levels", async () => {
        client.setState(SPACE, "io.lattice.roles", ROLES);
        store.getAppliedRoles(ROOM);
        const listener = vi.fn();
        store.subscribe(ROOM, listener);
        client.setState(SPACE, EventType.RoomPowerLevels, { users: {} });
        await flushRoleNotifications();
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it("does not tell rooms of a change elsewhere", async () => {
        client.setState(SPACE, "io.lattice.roles", ROLES);
        client.addRoom("!elsewhere:example.org", { space: true });
        store.getAppliedRoles(ROOM);
        const listener = vi.fn();
        store.subscribe(ROOM, listener);
        client.setState("!elsewhere:example.org", "io.lattice.member_roles", { roles: ["x"] }, `_${ALICE}`);
        client.setState(ROOM, EventType.RoomTopic, { topic: "hello" });
        await flushRoleNotifications();
        expect(listener).not.toHaveBeenCalled();
    });

    it("stops telling a listener that unsubscribed", async () => {
        const listener = vi.fn();
        const unsubscribe = store.subscribe(ROOM, listener);
        unsubscribe();
        client.setState(SPACE, "io.lattice.roles", ROLES);
        await flushRoleNotifications();
        expect(listener).not.toHaveBeenCalled();
    });

    it("lists the members of a role", () => {
        client.setState(SPACE, "io.lattice.roles", ROLES);
        assign(ALICE, ["admin", "mod"]);
        assign(BOB, ["mod", "unknown"]);
        client.setState(SPACE, "io.lattice.member_roles", { roles: ["mod"] }, "@carol:example.org");
        expect(store.getRoomRoles(SPACE)?.membersOf("mod").sort()).toEqual([ALICE, BOB]);
        expect(store.getRoomRoles(SPACE)?.hoisted.map((r) => r.id)).toEqual(["admin", "mod", "bots"]);
    });

    it("has no roles for a room it cannot work out, rather than failing", () => {
        vi.spyOn(client, "getRooms").mockImplementation(() => {
            throw new Error("boom");
        });
        expect(store.getMemberColour(ROOM, ALICE)).toBeNull();
    });
});
