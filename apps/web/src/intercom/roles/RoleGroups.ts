/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type LatticeRole } from "./LatticeRoles";

/** The members shown under one hoisted role. */
export interface RoleGroup<T> {
    role: LatticeRole;
    members: T[];
}

/**
 * Sorts members into the groups of the hoisted roles, in rank order: each member goes once,
 * under the highest-ranked hoisted role they have, keeping the order they came in. Groups
 * nobody is in are left out; `rest` is everybody without a hoisted role, in their order.
 */
export function groupByHoistedRole<T>(
    members: readonly T[],
    roles: readonly LatticeRole[],
    rolesOf: (member: T) => readonly LatticeRole[],
): { groups: RoleGroup<T>[]; rest: T[] } {
    const byRole = new Map<string, T[]>();
    const rest: T[] = [];
    for (const member of members) {
        // A member's roles come in rank order, so the first hoisted one is the highest
        const role = rolesOf(member).find((r) => r.hoist);
        if (!role) {
            rest.push(member);
            continue;
        }
        let group = byRole.get(role.id);
        if (!group) {
            group = [];
            byRole.set(role.id, group);
        }
        group.push(member);
    }
    const groups = roles
        .filter((role) => role.hoist && byRole.has(role.id))
        .map((role) => ({ role, members: byRole.get(role.id)! }));
    return { groups, rest };
}
