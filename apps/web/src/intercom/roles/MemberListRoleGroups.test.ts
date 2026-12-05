/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    isRoleGroupHeader,
    type MemberWithSeparator,
    SEPARATOR,
    withRoleGroups,
} from "../../components/viewmodels/memberlist/MemberListViewModel";
import { RoleStore } from "./RoleStore";
import { RolesTestClient } from "../../test/test-utils/roles";
import { type ThreePIDInvite } from "../../models/rooms/ThreePIDInvite";

const SPACE = "!space:example.org";

function member(name: string, isInvite = false): MemberWithSeparator {
    return {
        member: {
            roomId: SPACE,
            userId: `@${name}:example.org`,
            displayUserId: `@${name}:example.org`,
            name,
            rawDisplayName: name,
            disambiguate: false,
            powerLevel: 0,
            lastModifiedTime: 0,
            isInvite,
        },
    };
}

/** The list as text: headers as `# name count`, members by name. */
function show(items: MemberWithSeparator[]): string[] {
    return items.map((item) => {
        if (item === SEPARATOR) return "---";
        if (isRoleGroupHeader(item)) return `# ${item.roleGroup.name ?? "(rest)"} ${item.roleGroup.count}`;
        return item.member?.name ?? "(3pid)";
    });
}

describe("withRoleGroups", () => {
    let client: RolesTestClient;
    let store: RoleStore;

    beforeEach(() => {
        client = new RolesTestClient();
        client.addRoom(SPACE, { space: true });
        store = RoleStore.forClient(client.asClient);
    });

    afterEach(() => store.destroy());

    const list = [
        member("ada"),
        member("bob"),
        member("cy"),
        member("dee"),
        SEPARATOR,
        member("eve", true),
        { threePidInvite: {} as ThreePIDInvite },
    ] as MemberWithSeparator[];

    function assign(name: string, roles: string[]): void {
        client.setState(SPACE, "io.lattice.member_roles", { roles }, `_@${name}:example.org`);
    }

    it("leaves the list as it is without roles", () => {
        expect(withRoleGroups(list, store.getAppliedRoles(SPACE))).toBe(list);
    });

    it("leaves the list as it is without roles displayed separately", () => {
        client.setState(SPACE, "io.lattice.roles", { roles: [{ id: "reg", name: "Regulars", color: "#6875f5" }] });
        assign("ada", ["reg"]);
        expect(withRoleGroups(list, store.getAppliedRoles(SPACE))).toBe(list);
    });

    it("leaves the list as it is where nobody has a role displayed separately", () => {
        client.setState(SPACE, "io.lattice.roles", { roles: [{ id: "mod", name: "Moderator", hoist: true }] });
        expect(withRoleGroups(list, store.getAppliedRoles(SPACE))).toBe(list);
    });

    it("puts the joined members under headers, then the rest, then the invited as before", () => {
        client.setState(SPACE, "io.lattice.roles", {
            roles: [
                { id: "admin", name: "Admin", hoist: true },
                { id: "mod", name: "Moderator", hoist: true },
                { id: "reg", name: "Regulars" },
            ],
        });
        assign("cy", ["mod", "admin"]);
        assign("ada", ["mod"]);
        assign("bob", ["reg"]);
        // An invited member is not grouped, whatever their roles
        assign("eve", ["admin"]);
        expect(show(withRoleGroups(list, store.getAppliedRoles(SPACE)))).toEqual([
            "# Admin 1",
            "cy",
            "# Moderator 1",
            "ada",
            "# (rest) 2",
            "bob",
            "dee",
            "---",
            "eve",
            "(3pid)",
        ]);
    });

    it("has no header for the rest where everybody is in a group", () => {
        client.setState(SPACE, "io.lattice.roles", { roles: [{ id: "mod", name: "Moderator", hoist: true }] });
        for (const name of ["ada", "bob"]) assign(name, ["mod"]);
        expect(show(withRoleGroups(list.slice(0, 2), store.getAppliedRoles(SPACE)))).toEqual([
            "# Moderator 2",
            "ada",
            "bob",
        ]);
    });
});
