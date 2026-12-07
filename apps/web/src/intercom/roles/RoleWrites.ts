/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import {
    cleanRoleName,
    isRoleColour,
    type LatticeMemberRolesContent,
    type LatticeRole,
    type LatticeRolesContent,
    MEMBER_ROLES_EVENT_TYPE,
    memberRolesStateKey,
    parseMemberRoleIds,
    parseRoles,
    ROLES_EVENT_TYPE,
} from "./LatticeRoles";

/** What a role is made of when it is created or edited. */
export interface RoleFields {
    name: string;
    /** `#rrggbb` in either case, or undefined for no colour */
    color?: string;
    hoist: boolean;
}

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const ID_LENGTH = 8;

/** A new role id: 8 characters of `[a-z0-9]`, not one of `taken`. */
export function newRoleId(taken: Iterable<string>, random: () => number = Math.random): string {
    const used = new Set(taken);
    for (;;) {
        let id = "";
        for (let i = 0; i < ID_LENGTH; i++) id += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length)];
        if (!used.has(id)) return id;
    }
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Checks and cleans the fields of a role, or throws where they break the rules. */
function cleanFields(fields: RoleFields): { name: string; color?: string; hoist: boolean } {
    const name = cleanRoleName(fields.name);
    if (name === null) throw new Error("A role's name has 1 to 32 characters");
    if (fields.color !== undefined && !isRoleColour(fields.color)) throw new Error("A role's colour is #rrggbb");
    return { name, color: fields.color?.toLowerCase(), hoist: fields.hoist };
}

/**
 * The entry of the array for a role: the entry it was read from, with the fields this app does
 * not know kept, and its own fields as they are now (the colour in lower case, `hoist` always
 * written, no `color` for a role without one).
 */
export function roleEntry(role: LatticeRole): Record<string, unknown> {
    const entry: Record<string, unknown> = { ...role.raw, id: role.id, name: role.name };
    if (role.color) entry.color = role.color.toLowerCase();
    else delete entry.color;
    entry.hoist = role.hoist;
    return entry;
}

/**
 * The content of `io.lattice.roles` for `roles`, in their order, keeping the fields of the
 * previous content that this app does not know. Entries the reader dropped are not written again.
 */
export function rolesContent(previous: unknown, roles: readonly LatticeRole[]): LatticeRolesContent {
    return { ...(isObject(previous) ? previous : {}), roles: roles.map(roleEntry) };
}

/** `roles` with a new role at the end, the lowest rank. */
export function withNewRole(roles: readonly LatticeRole[], id: string, fields: RoleFields): LatticeRole[] {
    if (roles.some((role) => role.id === id)) throw new Error(`There is a role ${id} already`);
    const { name, color, hoist } = cleanFields(fields);
    return [...roles, { id, name, color, hoist, raw: {} }];
}

/** `roles` with the role `id` changed; its id, its rank and its unknown fields stay. */
export function withEditedRole(roles: readonly LatticeRole[], id: string, fields: RoleFields): LatticeRole[] {
    if (!roles.some((role) => role.id === id)) throw new Error(`There is no role ${id}`);
    const { name, color, hoist } = cleanFields(fields);
    return roles.map((role) => (role.id === id ? { ...role, name, color, hoist } : role));
}

/** `roles` without the role `id`. Assignments that name it are left alone. */
export function withoutRole(roles: readonly LatticeRole[], id: string): LatticeRole[] {
    return roles.filter((role) => role.id !== id);
}

/**
 * `roles` with the role `id` moved to `index` (0 is the highest rank), clamped to the list.
 * @knipignore - exported for tests
 */
export function withRoleMoved(roles: readonly LatticeRole[], id: string, index: number): LatticeRole[] {
    const from = roles.findIndex((role) => role.id === id);
    if (from < 0) return [...roles];
    const to = Math.max(0, Math.min(roles.length - 1, index));
    const moved = [...roles];
    const [role] = moved.splice(from, 1);
    moved.splice(to, 0, role);
    return moved;
}

/**
 * `roles` in the order of `order` (role ids, the highest first). Roles `order` does not name
 * (made meanwhile by somebody else) keep their order after those it does.
 */
export function withRoleOrder(roles: readonly LatticeRole[], order: readonly string[]): LatticeRole[] {
    const place = new Map(order.map((id, index) => [id, index]));
    return [...roles].sort(
        (a, b) => (place.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (place.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    );
}

/**
 * The content of a user's `io.lattice.member_roles` with `roleId` given or taken away. Fields
 * this app does not know are kept, and so are ids of roles it does not know (another app may have
 * just made the role); duplicates are dropped. Without any role left it is `{"roles": []}`.
 */
export function memberRolesContent(previous: unknown, roleId: string, assigned: boolean): LatticeMemberRolesContent {
    const ids = parseMemberRoleIds(previous).filter((id) => id !== roleId);
    if (assigned) ids.push(roleId);
    return { ...(isObject(previous) ? previous : {}), roles: ids };
}

/** The current content of `io.lattice.roles` in a room, as the server last sent it. */
function currentRolesContent(client: MatrixClient, roomId: string): unknown {
    return client.getRoom(roomId)?.currentState.getStateEvents(ROLES_EVENT_TYPE, "")?.getContent();
}

/**
 * Changes the roles of a room: reads the roles the room has now, applies `change` to them and
 * sends the result. Reading at the last moment keeps what somebody else changed meanwhile.
 */
export async function changeRoles(
    client: MatrixClient,
    roomId: string,
    change: (roles: LatticeRole[]) => LatticeRole[],
): Promise<void> {
    const previous = currentRolesContent(client, roomId);
    const content = rolesContent(previous, change(parseRoles(previous)));
    await client.sendStateEvent(roomId, ROLES_EVENT_TYPE, content, "");
}

/** Gives a user a role, or takes it away, in the room that holds the roles. */
export async function setMemberRole(
    client: MatrixClient,
    roomId: string,
    userId: string,
    roleId: string,
    assigned: boolean,
): Promise<void> {
    const stateKey = memberRolesStateKey(userId);
    const previous = client
        .getRoom(roomId)
        ?.currentState.getStateEvents(MEMBER_ROLES_EVENT_TYPE, stateKey)
        ?.getContent();
    await client.sendStateEvent(
        roomId,
        MEMBER_ROLES_EVENT_TYPE,
        memberRolesContent(previous, roleId, assigned),
        stateKey,
    );
}
