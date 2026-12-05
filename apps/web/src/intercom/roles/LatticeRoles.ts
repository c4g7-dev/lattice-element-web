/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * Lattice's roles, v1: a name, a colour, a rank and whether the role is shown as its own group in
 * the member list. They are cosmetic; permissions stay Matrix power levels. Lattice for Android
 * reads the same two events, so the format here must not drift from the spec (spec-roles.md):
 *
 *  - `io.lattice.roles`, state key `""`: `{ "roles": [{ id, name, color?, hoist? }, …] }`, the
 *    order of the array being the rank (the first role is the highest);
 *  - `io.lattice.member_roles`, state key `"_" + user ID`: `{ "roles": [role id, …] }`.
 */

/** The event that holds the roles of a space, or of a room that belongs to no space. */
export const ROLES_EVENT_TYPE = "io.lattice.roles";
/** The event that holds which roles one user has; its state key is {@link memberRolesStateKey}. */
export const MEMBER_ROLES_EVENT_TYPE = "io.lattice.member_roles";

/** A reader keeps no more than this many entries of the array; the rest are dropped. */
export const MAX_ROLES = 50;
/** The longest name of a role, after trimming. */
export const MAX_ROLE_NAME_LENGTH = 32;

const ROLE_ID = /^[a-z0-9_-]{1,32}$/;
const COLOUR = /^#[0-9a-fA-F]{6}$/;

/** One role as read from `io.lattice.roles`. */
export interface LatticeRole {
    /** Never changes once the role exists; assignments name it */
    id: string;
    /** Trimmed, 1–32 characters */
    name: string;
    /** `#rrggbb` in lower case, or undefined for a role without a colour */
    color?: string;
    /** Whether the role is shown as its own group in the member list */
    hoist: boolean;
    /** The entry as it was in the event, fields this app does not know included */
    raw: Record<string, unknown>;
}

/** What `io.lattice.roles` holds; `roles` and anything else a writer has to keep. */
export interface LatticeRolesContent {
    roles?: unknown;
    [key: string]: unknown;
}

/** What `io.lattice.member_roles` holds; `roles` and anything else a writer has to keep. */
export interface LatticeMemberRolesContent {
    roles?: unknown;
    [key: string]: unknown;
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether `value` is a colour as roles write it, `#rrggbb`, in either case. */
export function isRoleColour(value: unknown): value is string {
    return typeof value === "string" && COLOUR.test(value);
}

/** Whether `value` can be the id of a role. */
export function isRoleId(value: unknown): value is string {
    return typeof value === "string" && ROLE_ID.test(value);
}

/** The name of a role as it is shown and written, or null where it breaks the rules. */
export function cleanRoleName(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const name = value.trim();
    return name.length >= 1 && name.length <= MAX_ROLE_NAME_LENGTH ? name : null;
}

/**
 * Reads one entry of the array, or returns null for an entry that breaks the rules: an id that is
 * not `^[a-z0-9_-]{1,32}$`, a name that is not 1–32 characters once trimmed, a colour that is not
 * `#rrggbb`, or a `hoist` that is not a boolean. A colour or `hoist` of `null` counts as absent.
 */
export function parseRoleEntry(entry: unknown): LatticeRole | null {
    if (!isObject(entry)) return null;
    if (!isRoleId(entry.id)) return null;
    const name = cleanRoleName(entry.name);
    if (name === null) return null;

    let color: string | undefined;
    if (entry.color !== undefined && entry.color !== null) {
        if (!isRoleColour(entry.color)) return null;
        color = entry.color.toLowerCase();
    }

    let hoist = false;
    if (entry.hoist !== undefined && entry.hoist !== null) {
        if (typeof entry.hoist !== "boolean") return null;
        hoist = entry.hoist;
    }

    return { id: entry.id, name, color, hoist, raw: entry };
}

/**
 * The roles of an `io.lattice.roles` content in rank order, the highest first. A missing or
 * invalid `roles` means no roles; of the array only the first {@link MAX_ROLES} entries are read,
 * entries that break the rules are dropped, and of entries with the same id the first one wins.
 */
export function parseRoles(content: unknown): LatticeRole[] {
    if (!isObject(content) || !Array.isArray(content.roles)) return [];
    const roles: LatticeRole[] = [];
    const seen = new Set<string>();
    for (const entry of content.roles.slice(0, MAX_ROLES)) {
        const role = parseRoleEntry(entry);
        if (!role || seen.has(role.id)) continue;
        seen.add(role.id);
        roles.push(role);
    }
    return roles;
}

/** The state key of a user's `io.lattice.member_roles`: their user ID after an underscore. */
export function memberRolesStateKey(userId: string): string {
    // Matrix lets only the user themselves send a state event whose key starts with "@"
    return `_${userId}`;
}

/** The user a `io.lattice.member_roles` state key is about, or null for a key that is not one. */
export function userIdFromMemberRolesStateKey(stateKey: string | undefined): string | null {
    if (!stateKey?.startsWith("_") || stateKey.length < 2) return null;
    return stateKey.slice(1);
}

/**
 * The role ids an `io.lattice.member_roles` content names, in its order, each once. An empty or
 * invalid content names none. Whether an id belongs to a role is for the caller to check: ids of
 * unknown roles are ignored on read but kept on write.
 */
export function parseMemberRoleIds(content: unknown): string[] {
    if (!isObject(content) || !Array.isArray(content.roles)) return [];
    const ids: string[] = [];
    for (const id of content.roles) {
        if (typeof id === "string" && !ids.includes(id)) ids.push(id);
    }
    return ids;
}

/** The roles of `roles` that `ids` names, in rank order. */
export function rolesNamed(roles: readonly LatticeRole[], ids: readonly string[]): LatticeRole[] {
    if (ids.length === 0) return [];
    const named = new Set(ids);
    return roles.filter((role) => named.has(role.id));
}

/** The colour of a member: that of the highest-ranked of their roles that has one. */
export function memberColour(memberRoles: readonly LatticeRole[]): string | undefined {
    return memberRoles.find((role) => role.color)?.color;
}
