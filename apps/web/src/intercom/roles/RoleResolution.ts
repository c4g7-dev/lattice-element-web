/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { EventType, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

import { parseRoles, ROLES_EVENT_TYPE } from "./LatticeRoles";

/** What the resolution needs of the client. */
export type RoleRoomLookup = Pick<MatrixClient, "getRoom" | "getRooms">;

/** Plain string order of room IDs, the same on every platform (not the locale's). */
function byRoomId(a: string, b: string): number {
    if (a < b) return -1;
    return a > b ? 1 : 0;
}

/** Whether a room has an `io.lattice.roles` with at least one valid role. */
export function hasOwnRoles(room: Room): boolean {
    const content = room.currentState?.getStateEvents(ROLES_EVENT_TYPE, "")?.getContent();
    return parseRoles(content).length > 0;
}

/** Whether a space relation (`m.space.parent` or `m.space.child`) stands: it has a `via` list. */
function relationStands(content: Record<string, unknown> | undefined): boolean {
    return Array.isArray(content?.via);
}

/** The room `roomId` if it is a space the user has joined. */
function joinedSpace(client: RoleRoomLookup, roomId: string): Room | null {
    const room = client.getRoom(roomId);
    if (!room || room.getMyMembership() !== KnownMembership.Join || !room.isSpaceRoom()) return null;
    return room;
}

/**
 * The parents a room names in its `m.space.parent` events: the room IDs, and of them the ones it
 * calls canonical.
 */
function namedParents(room: Room): { all: string[]; canonical: string[] } {
    const all: string[] = [];
    const canonical: string[] = [];
    const events = room.currentState?.getStateEvents(EventType.SpaceParent);
    for (const event of Array.isArray(events) ? events : []) {
        const parentId = event.getStateKey();
        const content = event.getContent();
        if (!parentId || parentId === room.roomId || !relationStands(content)) continue;
        all.push(parentId);
        if (content.canonical === true) canonical.push(parentId);
    }
    return { all, canonical };
}

/** The spaces the user has joined that list `roomId` as a child in an `m.space.child`. */
function spacesListing(client: RoleRoomLookup, roomId: string): string[] {
    const found: string[] = [];
    for (const space of client.getRooms()) {
        if (space.roomId === roomId || space.getMyMembership() !== KnownMembership.Join || !space.isSpaceRoom()) {
            continue;
        }
        const relation = space.currentState?.getStateEvents(EventType.SpaceChild, roomId);
        if (relation && relationStands(relation.getContent())) found.push(space.roomId);
    }
    return found;
}

/**
 * The joined spaces a room belongs to: those named by its `m.space.parent` events, and those
 * that list it in an `m.space.child`, in plain order of their room IDs.
 */
export function joinedParentSpaces(client: RoleRoomLookup, room: Room): Room[] {
    const ids = new Set([...namedParents(room).all, ...spacesListing(client, room.roomId)]);
    return [...ids]
        .sort(byRoomId)
        .map((id) => joinedSpace(client, id))
        .filter((space): space is Room => space !== null);
}

/**
 * The room whose `io.lattice.roles` apply to `roomId`, or null where no roles apply:
 *  1. the room itself, if it has at least one valid role;
 *  2. otherwise its canonical parent space (an `m.space.parent` with `"canonical": true`) that
 *     the user has joined, if that space has roles;
 *  3. otherwise, of the joined parent spaces (from the room's `m.space.parent` or the joined
 *     spaces' `m.space.child`), the first one by room ID that has roles.
 * The assignments are read from the same room.
 */
export function findRolesRoom(client: RoleRoomLookup, roomId: string): Room | null {
    const room = client.getRoom(roomId);
    if (!room) return null;
    if (hasOwnRoles(room)) return room;

    for (const parentId of namedParents(room).canonical.sort(byRoomId)) {
        const parent = joinedSpace(client, parentId);
        if (parent && hasOwnRoles(parent)) return parent;
    }

    return joinedParentSpaces(client, room).find(hasOwnRoles) ?? null;
}

/**
 * Whether a room belongs to a space: it names a parent in an `m.space.parent`, or a space the
 * user has joined lists it as a child. Such a room takes its roles from its space, so it has no
 * Roles tab of its own.
 */
export function belongsToSpace(client: RoleRoomLookup, room: Room): boolean {
    return namedParents(room).all.length > 0 || spacesListing(client, room.roomId).length > 0;
}
