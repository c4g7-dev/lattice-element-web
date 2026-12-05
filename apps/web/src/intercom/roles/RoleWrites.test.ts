/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { parseRoles } from "./LatticeRoles";
import {
    changeRoles,
    memberRolesContent,
    newRoleId,
    roleEntry,
    rolesContent,
    setMemberRole,
    withEditedRole,
    withNewRole,
    withoutRole,
    withRoleMoved,
    withRoleOrder,
} from "./RoleWrites";
import { RolesTestClient } from "../../test/test-utils/roles";

const SPACE = "!space:example.org";

const content = {
    "org.example.top": "kept",
    "roles": [
        { "id": "admin", "name": "Admin", "color": "#E5484D", "hoist": true, "org.example.icon": "crown" },
        { id: "mod", name: "Moderator", color: "#30a46c", hoist: true },
        { id: "bots", name: "Bots" },
    ],
};

describe("writing io.lattice.roles", () => {
    it("writes every role back with the fields it does not know, the colour in lower case and hoist", () => {
        expect(rolesContent(content, parseRoles(content))).toStrictEqual({
            "org.example.top": "kept",
            "roles": [
                { "id": "admin", "name": "Admin", "color": "#e5484d", "hoist": true, "org.example.icon": "crown" },
                { id: "mod", name: "Moderator", color: "#30a46c", hoist: true },
                { id: "bots", name: "Bots", hoist: false },
            ],
        });
    });

    it("does not write the entries a reader drops", () => {
        const withBad = {
            roles: [
                { id: "BAD", name: "x" },
                { id: "mod", name: "Moderator" },
                { id: "mod", name: "Dup" },
            ],
        };
        expect(rolesContent(withBad, parseRoles(withBad))).toStrictEqual({
            roles: [{ id: "mod", name: "Moderator", hoist: false }],
        });
    });

    it("makes a content of its own where there was none", () => {
        expect(rolesContent(undefined, [])).toStrictEqual({ roles: [] });
    });

    it("adds a new role at the lowest rank, trimmed and in lower case", () => {
        const roles = withNewRole(parseRoles(content), "k3n9x0aa", {
            name: "  Regulars ",
            color: "#6875F5",
            hoist: false,
        });
        expect(roles.map((r) => r.id)).toEqual(["admin", "mod", "bots", "k3n9x0aa"]);
        expect(roleEntry(roles[3])).toStrictEqual({ id: "k3n9x0aa", name: "Regulars", color: "#6875f5", hoist: false });
    });

    it.each([
        ["an empty name", { name: "  ", hoist: false }],
        ["a name too long", { name: "n".repeat(33), hoist: false }],
        ["a colour that is not one", { name: "Ok", color: "red", hoist: false }],
    ])("refuses %s", (_, fields) => {
        expect(() => withNewRole([], "abc", fields)).toThrow();
    });

    it("refuses an id that is taken", () => {
        expect(() => withNewRole(parseRoles(content), "mod", { name: "M", hoist: false })).toThrow();
    });

    it("keeps the id, the rank and the unknown fields of an edited role", () => {
        const roles = withEditedRole(parseRoles(content), "admin", { name: "Owners", color: undefined, hoist: false });
        expect(rolesContent(content, roles).roles).toStrictEqual([
            { "id": "admin", "name": "Owners", "hoist": false, "org.example.icon": "crown" },
            { id: "mod", name: "Moderator", color: "#30a46c", hoist: true },
            { id: "bots", name: "Bots", hoist: false },
        ]);
    });

    it("deletes a role", () => {
        expect(withoutRole(parseRoles(content), "mod").map((r) => r.id)).toEqual(["admin", "bots"]);
    });

    it("moves a role, within the list", () => {
        const roles = parseRoles(content);
        expect(withRoleMoved(roles, "bots", 0).map((r) => r.id)).toEqual(["bots", "admin", "mod"]);
        expect(withRoleMoved(roles, "admin", 1).map((r) => r.id)).toEqual(["mod", "admin", "bots"]);
        expect(withRoleMoved(roles, "admin", 99).map((r) => r.id)).toEqual(["mod", "bots", "admin"]);
        expect(withRoleMoved(roles, "gone", 0).map((r) => r.id)).toEqual(["admin", "mod", "bots"]);
    });

    it("puts roles in an order, keeping roles it does not name at the end", () => {
        const roles = withNewRole(parseRoles(content), "new", { name: "New", hoist: false });
        expect(withRoleOrder(roles, ["bots", "admin", "mod"]).map((r) => r.id)).toEqual([
            "bots",
            "admin",
            "mod",
            "new",
        ]);
    });

    it("makes ids of 8 characters a-z0-9 that are not taken", () => {
        const sequence = [0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
        let i = 0;
        const id = newRoleId(["aaaaaaaa"], () => sequence[i++ % sequence.length]);
        expect(id).toBe("ssssssss");
        expect(newRoleId([])).toMatch(/^[a-z0-9]{8}$/);
    });

    it("sends the room's roles changed, with state key empty", async () => {
        const client = new RolesTestClient();
        client.addRoom(SPACE, { space: true });
        client.setState(SPACE, "io.lattice.roles", content);
        await changeRoles(client.asClient, SPACE, (roles) => withoutRole(roles, "bots"));
        expect(client.sendStateEvent).toHaveBeenCalledWith(
            SPACE,
            "io.lattice.roles",
            {
                "org.example.top": "kept",
                "roles": [
                    { "id": "admin", "name": "Admin", "color": "#e5484d", "hoist": true, "org.example.icon": "crown" },
                    { id: "mod", name: "Moderator", color: "#30a46c", hoist: true },
                ],
            },
            "",
        );
    });
});

describe("writing io.lattice.member_roles", () => {
    it("gives a first role", () => {
        expect(memberRolesContent(undefined, "mod", true)).toStrictEqual({ roles: ["mod"] });
        expect(memberRolesContent({}, "mod", true)).toStrictEqual({ roles: ["mod"] });
    });

    it("takes away the last role as an empty list", () => {
        expect(memberRolesContent({ roles: ["mod"] }, "mod", false)).toStrictEqual({ roles: [] });
    });

    it("keeps fields it does not know and ids of roles it does not know, and drops duplicates", () => {
        expect(memberRolesContent({ "roles": ["gone", "mod", "mod"], "org.example": true }, "reg", true)).toStrictEqual(
            {
                "roles": ["gone", "mod", "reg"],
                "org.example": true,
            },
        );
        expect(memberRolesContent({ roles: ["gone", "mod"] }, "mod", false)).toStrictEqual({ roles: ["gone"] });
    });

    it("gives a role once", () => {
        expect(memberRolesContent({ roles: ["mod"] }, "mod", true)).toStrictEqual({ roles: ["mod"] });
    });

    it("sends it with the user ID after an underscore as the state key", async () => {
        const client = new RolesTestClient();
        client.addRoom(SPACE, { space: true });
        client.setState(SPACE, "io.lattice.member_roles", { roles: ["mod"] }, "_@alice:example.org");

        await setMemberRole(client.asClient, SPACE, "@alice:example.org", "mod", false);
        expect(client.sendStateEvent).toHaveBeenLastCalledWith(
            SPACE,
            "io.lattice.member_roles",
            { roles: [] },
            "_@alice:example.org",
        );

        await setMemberRole(client.asClient, SPACE, "@bob:example.org", "reg", true);
        expect(client.sendStateEvent).toHaveBeenLastCalledWith(
            SPACE,
            "io.lattice.member_roles",
            { roles: ["reg"] },
            "_@bob:example.org",
        );
    });
});
