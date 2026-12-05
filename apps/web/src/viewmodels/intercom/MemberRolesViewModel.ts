/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import {
    BaseViewModel,
    type MemberRoleOption,
    type MemberRolesViewActions,
    type MemberRolesViewSnapshot,
    type RoleChip,
} from "@element-hq/web-shared-components";
import { logger } from "matrix-js-sdk/src/logger";

import { type LatticeRole, MEMBER_ROLES_EVENT_TYPE } from "../../intercom/roles/LatticeRoles";
import { roleColourForThemes } from "../../intercom/roles/RoleColour";
import { RoleStore, type RoomRoles } from "../../intercom/roles/RoleStore";
import { setMemberRole } from "../../intercom/roles/RoleWrites";

interface Props {
    /** The client; without one (a view drawn outside the logged-in app) no roles are shown */
    client: MatrixClient | null | undefined;
    /** The room the member is looked at in */
    roomId: string;
    /** The member */
    userId: string;
    /** Their name, for the title of the menu */
    memberName: string;
}

/** How long a change that went through waits for the server's echo before it is let go of. */
export const PENDING_ECHO_TIMEOUT_MS = 20_000;

/** A role as a chip or a checkbox shows it. */
export function roleChip(role: LatticeRole): RoleChip {
    return { id: role.id, name: role.name, colour: role.color ? roleColourForThemes(role.color) : undefined };
}

/**
 * A member's roles in a room: their chips for everybody, and for users who may give roles
 * (`io.lattice.member_roles` in the room that holds the roles) a checkbox per role. A change is
 * shown at once and kept until the server's echo agrees, or taken back where it fails.
 */
export class MemberRolesViewModel
    extends BaseViewModel<MemberRolesViewSnapshot, Props>
    implements MemberRolesViewActions
{
    private readonly store: RoleStore | null;
    /** Per role, what the user asked for and the server has not echoed yet */
    private readonly pending = new Map<string, boolean>();
    /** Roles whose change is still on its way */
    private readonly inFlight = new Set<string>();
    private failed = false;

    public constructor(props: Props) {
        const store = props.client ? RoleStore.forClient(props.client) : null;
        const applied = store?.getAppliedRoles(props.roomId) ?? null;
        super(props, MemberRolesViewModel.computeSnapshot(props, applied, new Map(), false));
        this.store = store;
        if (store) this.disposables.track(store.subscribe(props.roomId, this.refresh));
    }

    private static computeSnapshot(
        props: Props,
        applied: RoomRoles | null,
        pending: ReadonlyMap<string, boolean>,
        failed: boolean,
    ): MemberRolesViewSnapshot {
        if (!applied || !props.client) {
            return { memberName: props.memberName, chips: [], canAssign: false, options: [], failed };
        }
        const theirs = applied.rolesOf(props.userId);
        const canAssign = applied.room.currentState.maySendStateEvent(
            MEMBER_ROLES_EVENT_TYPE,
            props.client.getSafeUserId(),
        );
        const options: MemberRoleOption[] = canAssign
            ? applied.roles.map((role) => ({
                  ...roleChip(role),
                  assigned: pending.get(role.id) ?? theirs.includes(role),
                  pending: pending.has(role.id),
              }))
            : [];
        return { memberName: props.memberName, chips: theirs.map(roleChip), canAssign, options, failed };
    }

    private readonly refresh = (): void => {
        const applied = this.store?.getAppliedRoles(this.props.roomId) ?? null;
        // What the server now says is what was asked for: the change is done
        const theirs = applied?.rolesOf(this.props.userId) ?? [];
        for (const [roleId, assigned] of this.pending) {
            const has = theirs.some((role) => role.id === roleId);
            if (!this.inFlight.has(roleId) && has === assigned) this.pending.delete(roleId);
        }
        this.snapshot.set(MemberRolesViewModel.computeSnapshot(this.props, applied, this.pending, this.failed));
    };

    public setRole = (roleId: string, assigned: boolean): void => {
        const client = this.props.client;
        const applied = this.store?.getAppliedRoles(this.props.roomId);
        if (!client || !applied || this.inFlight.has(roleId)) return;
        this.pending.set(roleId, assigned);
        this.inFlight.add(roleId);
        this.failed = false;
        this.refresh();
        setMemberRole(client, applied.roomId, this.props.userId, roleId, assigned).then(
            () => {
                this.inFlight.delete(roleId);
                if (this.isDisposed) return;
                this.refresh();
                // Should the echo never come, the checkbox goes back to what the room says
                const timer = setTimeout(() => {
                    // Unless the role was changed again since
                    if (this.inFlight.has(roleId) || this.pending.get(roleId) !== assigned) return;
                    this.pending.delete(roleId);
                    this.refresh();
                }, PENDING_ECHO_TIMEOUT_MS);
                this.disposables.track(() => clearTimeout(timer));
            },
            (error) => {
                logger.warn(`Lattice roles: could not change role ${roleId} of ${this.props.userId}`, error);
                this.inFlight.delete(roleId);
                this.pending.delete(roleId);
                this.failed = true;
                if (!this.isDisposed) this.refresh();
            },
        );
    };
}
