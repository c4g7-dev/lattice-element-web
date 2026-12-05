/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { beforeEach, describe, expect, it } from "vitest";
import { EventType } from "matrix-js-sdk/src/matrix";

import { belongsToSpace, findRolesRoom, hasOwnRoles, joinedParentSpaces } from "./RoleResolution";
import { RolesTestClient } from "../../test/test-utils/roles";

const ROOM = "!room:example.org";
const ROLES = { roles: [{ id: "mod", name: "Moderator", color: "#30a46c" }] };
const via = ["example.org"];

describe("findRolesRoom", () => {
    let client: RolesTestClient;

    beforeEach(() => {
        client = new RolesTestClient();
        client.addRoom(ROOM);
    });

    function space(roomId: string, { roles = true, joined = true } = {}): void {
        client.addRoom(roomId, { space: true, joined });
        if (roles) client.setState(roomId, "io.lattice.roles", ROLES);
    }

    function parent(roomId: string, canonical = false): void {
        client.setState(ROOM, EventType.SpaceParent, { via, ...(canonical ? { canonical: true } : {}) }, roomId);
    }

    function child(spaceId: string): void {
        client.setState(spaceId, EventType.SpaceChild, { via }, ROOM);
    }

    const found = (): string | undefined => findRolesRoom(client, ROOM)?.roomId;

    it("takes the room's own roles first", () => {
        space("!a:example.org");
        parent("!a:example.org", true);
        client.setState(ROOM, "io.lattice.roles", ROLES);
        expect(found()).toBe(ROOM);
    });

    it("passes over the room's own roles event where it has no valid role", () => {
        space("!a:example.org");
        parent("!a:example.org");
        client.setState(ROOM, "io.lattice.roles", { roles: [{ id: "BAD", name: "x" }] });
        expect(found()).toBe("!a:example.org");
    });

    it("takes the canonical parent before a parent that comes first by ID", () => {
        space("!a:example.org");
        space("!z:example.org");
        parent("!a:example.org");
        parent("!z:example.org", true);
        expect(found()).toBe("!z:example.org");
    });

    it("passes over a canonical parent without roles", () => {
        space("!a:example.org");
        space("!z:example.org", { roles: false });
        parent("!a:example.org");
        parent("!z:example.org", true);
        expect(found()).toBe("!a:example.org");
    });

    it("passes over a canonical parent the user has not joined", () => {
        space("!a:example.org", { joined: false });
        space("!z:example.org");
        parent("!a:example.org", true);
        parent("!z:example.org");
        expect(found()).toBe("!z:example.org");
    });

    it("takes the first joined parent by room ID in plain string order, not the locale's", () => {
        // "!Z" comes before "!a" in plain order (upper case first), after it in a locale's
        space("!a:example.org");
        space("!Z:example.org");
        parent("!a:example.org");
        parent("!Z:example.org");
        expect(found()).toBe("!Z:example.org");
    });

    it("counts the spaces that list the room as a child as parents", () => {
        space("!b:example.org");
        space("!c:example.org");
        parent("!c:example.org");
        child("!b:example.org");
        expect(found()).toBe("!b:example.org");
    });

    it("passes over parents without roles", () => {
        space("!a:example.org", { roles: false });
        space("!b:example.org");
        parent("!a:example.org");
        parent("!b:example.org");
        expect(found()).toBe("!b:example.org");
    });

    it("passes over relations without a via list", () => {
        space("!a:example.org");
        space("!b:example.org");
        client.setState(ROOM, EventType.SpaceParent, {}, "!a:example.org");
        client.setState("!a:example.org", EventType.SpaceChild, { via: "example.org" }, ROOM);
        parent("!b:example.org");
        expect(found()).toBe("!b:example.org");
    });

    it("passes over parents that are not spaces", () => {
        client.addRoom("!a:example.org");
        client.setState("!a:example.org", "io.lattice.roles", ROLES);
        parent("!a:example.org");
        expect(found()).toBeUndefined();
    });

    it("finds none without roles anywhere", () => {
        space("!a:example.org", { roles: false });
        parent("!a:example.org", true);
        expect(found()).toBeUndefined();
        expect(findRolesRoom(client, "!unknown:example.org")).toBeNull();
    });

    it("lists the joined parent spaces in order", () => {
        space("!b:example.org");
        space("!a:example.org", { joined: false });
        space("!c:example.org");
        parent("!c:example.org");
        parent("!a:example.org");
        child("!b:example.org");
        expect(joinedParentSpaces(client, client.getRoom(ROOM)!).map((r) => r.roomId)).toEqual([
            "!b:example.org",
            "!c:example.org",
        ]);
    });
});

describe("hasOwnRoles and belongsToSpace", () => {
    it("tell a room with roles and a room in a space", () => {
        const client = new RolesTestClient();
        const room = client.addRoom(ROOM);
        expect(hasOwnRoles(room)).toBe(false);
        expect(belongsToSpace(client, room)).toBe(false);

        client.setState(ROOM, "io.lattice.roles", ROLES);
        expect(hasOwnRoles(room)).toBe(true);

        client.addRoom("!s:example.org", { space: true });
        client.setState("!s:example.org", EventType.SpaceChild, { via }, ROOM);
        expect(belongsToSpace(client, room)).toBe(true);
    });
});
