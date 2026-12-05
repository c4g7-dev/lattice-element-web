/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { parseRoles, rolesNamed } from "./LatticeRoles";
import { groupByHoistedRole } from "./RoleGroups";

const roles = parseRoles({
    roles: [
        { id: "admin", name: "Admin", color: "#e5484d", hoist: true },
        { id: "mod", name: "Moderator", color: "#30a46c", hoist: true },
        { id: "reg", name: "Regulars", color: "#6875f5", hoist: false },
        { id: "bots", name: "Bots", hoist: true },
    ],
});

const assignments: Record<string, string[]> = {
    ada: ["mod", "admin"],
    bob: ["reg"],
    cy: ["reg", "mod"],
    dee: [],
    eve: ["bots"],
    fay: ["mod"],
};

function group(members: string[]): { groups: [string, string[]][]; rest: string[] } {
    const { groups, rest } = groupByHoistedRole(members, roles, (m) => rolesNamed(roles, assignments[m] ?? []));
    return { groups: groups.map((g) => [g.role.id, g.members]), rest };
}

describe("groupByHoistedRole", () => {
    it("puts each member once, under their highest hoisted role, groups in rank order", () => {
        expect(group(["dee", "fay", "eve", "cy", "bob", "ada"])).toEqual({
            groups: [
                ["admin", ["ada"]],
                ["mod", ["fay", "cy"]],
                ["bots", ["eve"]],
            ],
            rest: ["dee", "bob"],
        });
    });

    it("keeps the order the members came in, within a group and in the rest", () => {
        expect(group(["cy", "fay", "bob", "dee"]).groups).toEqual([["mod", ["cy", "fay"]]]);
        expect(group(["dee", "bob"]).rest).toEqual(["dee", "bob"]);
    });

    it("leaves out groups nobody is in", () => {
        expect(group(["eve", "bob"]).groups.map(([id]) => id)).toEqual(["bots"]);
    });

    it("makes no groups without hoisted roles", () => {
        const plain = parseRoles({ roles: [{ id: "reg", name: "Regulars", color: "#6875f5" }] });
        const { groups, rest } = groupByHoistedRole(["bob", "cy"], plain, (m) => rolesNamed(plain, assignments[m]));
        expect(groups).toEqual([]);
        expect(rest).toEqual(["bob", "cy"]);
    });
});
