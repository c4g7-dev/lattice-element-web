/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventType, type MatrixClient } from "matrix-js-sdk/src/matrix";

import { hasRolesTab } from "./RolesSettingsTab";
import DMRoomMap from "../../utils/DMRoomMap";
import { ME, RolesTestClient } from "../../test/test-utils/roles";

const SPACE = "!space:example.org";
const ROOM = "!room:example.org";
const DM = "!dm:example.org";

describe("hasRolesTab", () => {
    let client: RolesTestClient;

    beforeEach(() => {
        client = new RolesTestClient();
        for (const roomId of [SPACE, ROOM, DM]) {
            client.addRoom(roomId, { space: roomId === SPACE });
            client.setState(roomId, EventType.RoomPowerLevels, { users: { [ME]: 100 }, state_default: 50 });
        }
        DMRoomMap.setShared({
            getUserIdForRoomId: (roomId: string) => (roomId === DM ? "@ada:example.org" : undefined),
        } as unknown as DMRoomMap);
    });

    afterEach(() => {
        DMRoomMap.setShared(undefined as unknown as DMRoomMap);
    });

    const has = (roomId: string): boolean => hasRolesTab(client.asClient, client.getRoom(roomId)!);

    it("is in a space's settings, and in those of a room that belongs to no space", () => {
        expect(has(SPACE)).toBe(true);
        expect(has(ROOM)).toBe(true);
    });

    it("is not in the settings of a space's room, unless it has roles of its own", () => {
        client.setState(SPACE, EventType.SpaceChild, { via: ["example.org"] }, ROOM);
        expect(has(ROOM)).toBe(false);
        client.setState(ROOM, "io.lattice.roles", { roles: [{ id: "mod", name: "Moderator" }] });
        expect(has(ROOM)).toBe(true);
    });

    it("is not in a conversation with one person", () => {
        expect(has(DM)).toBe(false);
    });

    it("is only for those the power levels let send io.lattice.roles", () => {
        client.setState(SPACE, EventType.RoomPowerLevels, {
            users: { [ME]: 50 },
            state_default: 50,
            events: { "io.lattice.roles": 100 },
        });
        expect(has(SPACE)).toBe(false);
    });

    it("is not there, rather than failing, where the room cannot be looked at", () => {
        const broken = { getSafeUserId: vi.fn(() => ME) } as unknown as MatrixClient;
        expect(hasRolesTab(broken, client.getRoom(ROOM)!)).toBe(false);
    });
});
