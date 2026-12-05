/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
    MAX_ROLES,
    memberColour,
    memberRolesStateKey,
    parseMemberRoleIds,
    parseRoleEntry,
    parseRoles,
    rolesNamed,
    userIdFromMemberRolesStateKey,
} from "./LatticeRoles";

const admin = { id: "admin", name: "Admin", color: "#e5484d", hoist: true };

describe("parseRoles", () => {
    it("reads the spec's example in rank order", () => {
        const roles = parseRoles({
            roles: [
                { id: "admin", name: "Admin", color: "#e5484d", hoist: true },
                { id: "mod", name: "Moderator", color: "#30a46c", hoist: true },
                { id: "reg", name: "Regulars", color: "#6875f5", hoist: false },
                { id: "bots", name: "Bots", hoist: true },
            ],
        });
        expect(roles.map(({ id, name, color, hoist }) => ({ id, name, color, hoist }))).toEqual([
            { id: "admin", name: "Admin", color: "#e5484d", hoist: true },
            { id: "mod", name: "Moderator", color: "#30a46c", hoist: true },
            { id: "reg", name: "Regulars", color: "#6875f5", hoist: false },
            { id: "bots", name: "Bots", color: undefined, hoist: true },
        ]);
    });

    it.each([
        ["no content", undefined],
        ["null", null],
        ["an empty content", {}],
        ["roles that are not an array", { roles: { admin } }],
        ["roles that are a string", { roles: "admin" }],
        ["roles that are null", { roles: null }],
        ["a content that is an array", [admin]],
    ])("finds no roles in %s", (_, content) => {
        expect(parseRoles(content)).toEqual([]);
    });

    it("keeps the first entry of an id and drops the later ones", () => {
        const roles = parseRoles({ roles: [admin, { id: "admin", name: "Second", hoist: false }] });
        expect(roles).toHaveLength(1);
        expect(roles[0].name).toBe("Admin");
    });

    it("lets a valid entry have an id whose earlier entry was dropped as invalid", () => {
        const roles = parseRoles({
            roles: [
                { id: "admin", name: "" },
                { id: "admin", name: "Admin" },
            ],
        });
        expect(roles.map((r) => r.name)).toEqual(["Admin"]);
    });

    it(`reads no more than the first ${MAX_ROLES} entries`, () => {
        const entries = Array.from({ length: 60 }, (_, i) => ({ id: `r${i}`, name: `Role ${i}` }));
        const roles = parseRoles({ roles: entries });
        expect(roles).toHaveLength(MAX_ROLES);
        expect(roles[MAX_ROLES - 1].id).toBe(`r${MAX_ROLES - 1}`);
    });

    it("drops the entries after the 50th even where earlier ones were invalid", () => {
        const entries: unknown[] = Array.from({ length: 50 }, (_, i) => (i === 0 ? null : { id: `r${i}`, name: "R" }));
        entries.push({ id: "late", name: "Late" });
        const roles = parseRoles({ roles: entries });
        expect(roles).toHaveLength(49);
        expect(roles.some((r) => r.id === "late")).toBe(false);
    });

    it("keeps the entries around one that is invalid", () => {
        const roles = parseRoles({ roles: [admin, { id: "Bad Id", name: "X" }, { id: "mod", name: "Moderator" }] });
        expect(roles.map((r) => r.id)).toEqual(["admin", "mod"]);
    });

    it("keeps the fields it does not know in the entry it read", () => {
        const [role] = parseRoles({ roles: [{ ...admin, "icon": "crown", "org.example.x": 1 }] });
        expect(role.raw).toEqual({ ...admin, "icon": "crown", "org.example.x": 1 });
    });
});

describe("parseRoleEntry", () => {
    const valid = { id: "mod", name: "Moderator" };

    it.each([
        ["null", null],
        ["a string", "mod"],
        ["a number", 5],
        ["an array", [valid]],
    ])("drops an entry that is %s", (_, entry) => {
        expect(parseRoleEntry(entry)).toBeNull();
    });

    it.each([
        ["missing", undefined],
        ["not a string", 7],
        ["empty", ""],
        ["33 characters", "a".repeat(33)],
        ["in upper case", "Mod"],
        ["with a space", "mod s"],
        ["with a dot", "mod.s"],
        ["with an at sign", "@mod"],
        ["with a colon", "a:b"],
        ["with a letter outside a-z", "modé"],
    ])("drops an entry whose id is %s", (_, id) => {
        expect(parseRoleEntry({ ...valid, id })).toBeNull();
    });

    it.each([["a"], ["a".repeat(32)], ["a_b-c"], ["0-9"], ["_"], ["-"]])("takes the id %s", (id) => {
        expect(parseRoleEntry({ ...valid, id })?.id).toBe(id);
    });

    it.each([
        ["missing", undefined],
        ["null", null],
        ["not a string", 12],
        ["empty", ""],
        ["only spaces", "   "],
        ["33 characters once trimmed", ` ${"n".repeat(33)} `],
    ])("drops an entry whose name is %s", (_, name) => {
        expect(parseRoleEntry({ ...valid, name })).toBeNull();
    });

    it("trims the name", () => {
        expect(parseRoleEntry({ ...valid, name: `  ${"n".repeat(32)}\t` })?.name).toBe("n".repeat(32));
        expect(parseRoleEntry({ ...valid, name: " Moderator " })?.name).toBe("Moderator");
    });

    it("reads a colour in upper case, as lower case", () => {
        expect(parseRoleEntry({ ...valid, color: "#E5484D" })?.color).toBe("#e5484d");
    });

    it.each([
        ["absent", undefined],
        ["null", null],
    ])("gives a role whose colour is %s no colour", (_, color) => {
        const role = parseRoleEntry({ ...valid, color });
        expect(role).not.toBeNull();
        expect(role?.color).toBeUndefined();
    });

    it.each([
        ["a name", "red"],
        ["three digits", "#fff"],
        ["five digits", "#e5484"],
        ["seven digits", "#e5484d0"],
        ["without #", "e5484d"],
        ["not hex", "#gggggg"],
        ["with alpha", "#e5484dff"],
        ["a number", 0xe5484d],
        ["empty", ""],
    ])("drops an entry whose colour is %s", (_, color) => {
        expect(parseRoleEntry({ ...valid, color })).toBeNull();
    });

    it.each([
        ["absent", undefined, false],
        ["null", null, false],
        ["true", true, true],
        ["false", false, false],
    ])("reads hoist %s as %s", (_, hoist, expected) => {
        expect(parseRoleEntry({ ...valid, hoist })?.hoist).toBe(expected);
    });

    it.each([
        ["a string", "true"],
        ["a number", 1],
        ["an object", {}],
    ])("drops an entry whose hoist is %s", (_, hoist) => {
        expect(parseRoleEntry({ ...valid, hoist })).toBeNull();
    });
});

describe("member roles", () => {
    it("puts an underscore before the user ID in the state key", () => {
        expect(memberRolesStateKey("@alice:example.org")).toBe("_@alice:example.org");
    });

    it.each([
        ["_@alice:example.org", "@alice:example.org"],
        ["@alice:example.org", null],
        ["_", null],
        ["", null],
        [undefined, null],
    ])("reads the user of the state key %s as %s", (stateKey, userId) => {
        expect(userIdFromMemberRolesStateKey(stateKey)).toBe(userId);
    });

    it.each([
        ["no content", undefined, []],
        ["an empty content", {}, []],
        ["an empty list", { roles: [] }, []],
        ["roles that are not a list", { roles: "mod" }, []],
        ["a list with other things than ids", { roles: ["mod", 3, null, { id: "x" }, "reg"] }, ["mod", "reg"]],
        ["an id twice", { roles: ["mod", "reg", "mod"] }, ["mod", "reg"]],
    ])("reads %s", (_, content, ids) => {
        expect(parseMemberRoleIds(content)).toEqual(ids);
    });

    it("names the known roles in rank order, whatever the order of the ids", () => {
        const roles = parseRoles({
            roles: [admin, { id: "mod", name: "Moderator" }, { id: "reg", name: "Regulars" }],
        });
        expect(rolesNamed(roles, ["reg", "gone", "admin"]).map((r) => r.id)).toEqual(["admin", "reg"]);
        expect(rolesNamed(roles, [])).toEqual([]);
    });
});

describe("memberColour", () => {
    const roles = parseRoles({
        roles: [
            { id: "bots", name: "Bots" },
            { id: "mod", name: "Moderator", color: "#30a46c" },
            { id: "reg", name: "Regulars", color: "#6875f5" },
        ],
    });

    it("is the colour of the highest-ranked role that has one", () => {
        expect(memberColour(roles)).toBe("#30a46c");
        expect(memberColour(roles.slice(2))).toBe("#6875f5");
    });

    it("is undefined without a coloured role", () => {
        expect(memberColour(roles.slice(0, 1))).toBeUndefined();
        expect(memberColour([])).toBeUndefined();
    });
});
