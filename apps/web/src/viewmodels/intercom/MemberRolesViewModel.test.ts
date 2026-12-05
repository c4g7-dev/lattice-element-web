/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventType } from "matrix-js-sdk/src/matrix";

import { MemberRolesViewModel, PENDING_ECHO_TIMEOUT_MS } from "./MemberRolesViewModel";
import { RoleStore } from "../../intercom/roles/RoleStore";
import { flushRoleNotifications, ME, RolesTestClient } from "../../test/test-utils/roles";

const SPACE = "!space:example.org";
const ROOM = "!room:example.org";
const ALICE = "@alice:example.org";

const ROLES = {
    roles: [
        { id: "admin", name: "Admin", color: "#e5484d", hoist: true },
        { id: "mod", name: "Moderator", color: "#30a46c", hoist: true },
        { id: "bots", name: "Bots" },
    ],
};

describe("MemberRolesViewModel", () => {
    let client: RolesTestClient;
    let vm: MemberRolesViewModel | undefined;

    beforeEach(() => {
        client = new RolesTestClient();
        client.addRoom(SPACE, { space: true });
        client.addRoom(ROOM);
        client.setState(ROOM, EventType.SpaceParent, { via: ["example.org"], canonical: true }, SPACE);
        client.setState(SPACE, EventType.RoomPowerLevels, { users: { [ME]: 100 }, state_default: 50 });
        client.setState(SPACE, "io.lattice.roles", ROLES);
        client.setState(SPACE, "io.lattice.member_roles", { roles: ["bots", "mod"] }, `_${ALICE}`);
    });

    afterEach(() => {
        vi.useRealTimers();
        vm?.dispose();
        RoleStore.forClient(client.asClient).destroy();
    });

    function make(userId = ALICE): MemberRolesViewModel {
        vm = new MemberRolesViewModel({ client: client.asClient, roomId: ROOM, userId, memberName: "Alice" });
        return vm;
    }

    it("shows the member's roles as chips in rank order", () => {
        const { chips } = make().getSnapshot();
        expect(chips.map((c) => c.name)).toEqual(["Moderator", "Bots"]);
        expect(chips[0].colour).toEqual({ dark: "#30a46c", light: "#30a46c" });
        expect(chips[1].colour).toBeUndefined();
    });

    it("offers every role to a user who may give roles", () => {
        const { canAssign, options } = make().getSnapshot();
        expect(canAssign).toBe(true);
        expect(options.map((o) => [o.id, o.assigned])).toEqual([
            ["admin", false],
            ["mod", true],
            ["bots", true],
        ]);
    });

    it("offers nothing to a user the power levels do not let send io.lattice.member_roles", () => {
        client.setState(SPACE, EventType.RoomPowerLevels, {
            users: { [ME]: 100 },
            state_default: 50,
            events: { "io.lattice.member_roles": 101 },
        });
        const snapshot = make().getSnapshot();
        expect(snapshot.canAssign).toBe(false);
        expect(snapshot.options).toEqual([]);
        expect(snapshot.chips).toHaveLength(2);
    });

    it("has nothing where no roles apply", () => {
        client.setState(SPACE, "io.lattice.roles", {});
        expect(make().getSnapshot()).toEqual({
            memberName: "Alice",
            chips: [],
            canAssign: false,
            options: [],
            failed: false,
        });
    });

    it("has nothing without a client", () => {
        vm = new MemberRolesViewModel({ client: null, roomId: ROOM, userId: ALICE, memberName: "Alice" });
        expect(vm.getSnapshot().chips).toEqual([]);
        vm.setRole("admin", true);
    });

    it("gives a role in the room that holds the roles, keeping the others", async () => {
        const model = make();
        model.setRole("admin", true);
        expect(client.sendStateEvent).toHaveBeenCalledWith(
            SPACE,
            "io.lattice.member_roles",
            { roles: ["bots", "mod", "admin"] },
            `_${ALICE}`,
        );
        // Shown at once, before the server's echo
        expect(model.getSnapshot().options.find((o) => o.id === "admin")).toMatchObject({ assigned: true });
        await flushRoleNotifications();
        await flushRoleNotifications();
        expect(model.getSnapshot().options.find((o) => o.id === "admin")).toMatchObject({
            assigned: true,
            pending: false,
        });
        expect(model.getSnapshot().chips.map((c) => c.id)).toEqual(["admin", "mod", "bots"]);
    });

    it("takes the last role away as an empty list", async () => {
        client.setState(SPACE, "io.lattice.member_roles", { roles: ["mod"] }, `_${ALICE}`);
        make().setRole("mod", false);
        expect(client.sendStateEvent).toHaveBeenCalledWith(
            SPACE,
            "io.lattice.member_roles",
            { roles: [] },
            `_${ALICE}`,
        );
    });

    it("keeps a change on screen until the server's echo agrees", async () => {
        let finish!: () => void;
        client.sendStateEvent.mockImplementationOnce(
            () => new Promise((resolve) => (finish = () => resolve({ event_id: "$x" }))),
        );
        const model = make();
        model.setRole("admin", true);
        expect(model.getSnapshot().options[0]).toMatchObject({ assigned: true, pending: true });
        // The request went through, the echo has not come yet
        finish();
        await flushRoleNotifications();
        expect(model.getSnapshot().options[0]).toMatchObject({ assigned: true });
        client.setState(SPACE, "io.lattice.member_roles", { roles: ["bots", "mod", "admin"] }, `_${ALICE}`);
        await flushRoleNotifications();
        expect(model.getSnapshot().options[0]).toMatchObject({ assigned: true, pending: false });
    });

    it("lets go of a change whose echo never comes", async () => {
        vi.useFakeTimers();
        client.sendStateEvent.mockResolvedValueOnce({ event_id: "$lost" });
        const model = make();
        model.setRole("admin", true);
        await vi.advanceTimersByTimeAsync(0);
        expect(model.getSnapshot().options[0]).toMatchObject({ assigned: true, pending: true });
        await vi.advanceTimersByTimeAsync(PENDING_ECHO_TIMEOUT_MS);
        expect(model.getSnapshot().options[0]).toMatchObject({ assigned: false, pending: false });
        vi.useRealTimers();
    });

    it("goes back and says so where the change fails", async () => {
        client.sendStateEvent.mockRejectedValueOnce(new Error("M_FORBIDDEN"));
        const model = make();
        model.setRole("admin", true);
        await flushRoleNotifications();
        await vi.waitFor(() => expect(model.getSnapshot().failed).toBe(true));
        expect(model.getSnapshot().options[0]).toMatchObject({ assigned: false, pending: false });
    });

    it("follows a change of the member's roles made elsewhere", async () => {
        const model = make();
        client.setState(SPACE, "io.lattice.member_roles", { roles: [] }, `_${ALICE}`);
        await flushRoleNotifications();
        expect(model.getSnapshot().chips).toEqual([]);
    });
});
