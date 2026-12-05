/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    type MatrixClient,
    type MatrixEvent,
    type Room,
    type RoomMember,
    RoomStateEvent,
} from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { logger } from "matrix-js-sdk/src/logger";
import {
    BaseViewModel,
    type RoleEditorState,
    type RoleMemberEntry,
    type RoleNameProblem,
    type RoleRow,
    type RolesSettingsViewActions,
    type RolesSettingsViewSnapshot,
} from "@element-hq/web-shared-components";

import {
    isRoleColour,
    type LatticeRole,
    MAX_ROLE_NAME_LENGTH,
    MEMBER_ROLES_EVENT_TYPE,
    ROLES_EVENT_TYPE,
} from "../../intercom/roles/LatticeRoles";
import { ROLE_PALETTE, roleColourForThemes } from "../../intercom/roles/RoleColour";
import { RoleStore, type RoomRoles } from "../../intercom/roles/RoleStore";
import {
    changeRoles,
    newRoleId,
    type RoleFields,
    setMemberRole,
    withEditedRole,
    withNewRole,
    withoutRole,
    withRoleOrder,
} from "../../intercom/roles/RoleWrites";
import { mediaFromMxc } from "../../customisations/Media";

interface Props {
    client: MatrixClient;
    /** The space, or the room that belongs to no space, whose roles are edited */
    roomId: string;
}

/** How long the order waits after the last move before it is sent, so a run of moves is one change. */
export const REORDER_DELAY_MS = 400;
/** The most members the search for members to add shows. */
const MAX_CANDIDATES = 8;
const AVATAR_SIZE = 28;

/** What the user typed into the editor, from which the editor's snapshot is worked out. */
interface Draft {
    roleId?: string;
    name: string;
    /** Whether the name was changed, so that a problem with it is worth showing */
    nameTouched: boolean;
    colour?: string;
    customHex: string;
    hoist: boolean;
    memberSearch: string;
}

/** The roles as they will be once a change of the user's own reaches the server. */
interface Expected {
    roles: LatticeRole[];
    /** The `io.lattice.roles` event the change was made on */
    baseEventId: string | undefined;
}

/** `#rrggbb` in lower case for what is typed as a colour, with or without `#`; null if it is not one. */
export function readHex(text: string): string | null {
    const trimmed = text.trim();
    const hex = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
    return isRoleColour(hex) ? hex.toLowerCase() : null;
}

function nameProblem(name: string): RoleNameProblem | undefined {
    const trimmed = name.trim();
    if (trimmed.length === 0) return "empty";
    if (trimmed.length > MAX_ROLE_NAME_LENGTH) return "too_long";
    return undefined;
}

function byName(a: RoleMemberEntry, b: RoleMemberEntry): number {
    return a.name.localeCompare(b.name) || (a.userId < b.userId ? -1 : 1);
}

/**
 * The Roles settings of a space, or of a room that belongs to no space: its own roles (not those
 * of a parent), to create, edit, reorder and delete, and who has each of them. Every change reads
 * the roles as the server last sent them and sends them back changed, keeping what it does not
 * know; the list shows the change at once and follows the server once its echo is in.
 */
export class RolesSettingsViewModel
    extends BaseViewModel<RolesSettingsViewSnapshot, Props>
    implements RolesSettingsViewActions
{
    private readonly store: RoleStore;
    private draft: Draft | null = null;
    private deletingId: string | null = null;
    private expected: Expected | null = null;
    private writes = 0;
    private failed = false;
    private reorderTimer: ReturnType<typeof setTimeout> | null = null;
    /** Per member, a change of the edited role's members that the server has not echoed yet */
    private readonly pendingMembers = new Map<string, boolean>();

    public constructor(props: Props) {
        super(props, { roles: [], canAssign: false, palette: [...ROLE_PALETTE], busy: false, failed: false });
        this.store = RoleStore.forClient(props.client);
        this.disposables.track(this.store.subscribe(props.roomId, this.refresh));
        // Who is in the room decides whom the search finds and who counts as a member of a role
        this.disposables.trackListener(
            props.client,
            RoomStateEvent.Members,
            this.onMembers as (...args: unknown[]) => void,
        );
        this.disposables.track(() => {
            if (this.reorderTimer) clearTimeout(this.reorderTimer);
        });
        this.refresh();
    }

    private get room(): Room | null {
        return this.props.client.getRoom(this.props.roomId);
    }

    private get roomRoles(): RoomRoles | null {
        return this.store.getRoomRoles(this.props.roomId);
    }

    private currentRolesEventId(): string | undefined {
        return this.room?.currentState.getStateEvents(ROLES_EVENT_TYPE, "")?.getId();
    }

    /** The roles as shown: as expected after the user's own change, or as the server has them. */
    private shownRoles(): readonly LatticeRole[] {
        return this.expected?.roles ?? this.roomRoles?.roles ?? [];
    }

    private readonly onMembers = (event: MatrixEvent, _state: unknown, member: RoomMember): void => {
        if (member.roomId === this.props.roomId) this.refresh();
    };

    /** The members that have a role, leaving out those who left the room or were banned from it. */
    private membersOf(roleId: string): string[] {
        const room = this.room;
        const members = this.roomRoles?.membersOf(roleId) ?? [];
        return members.filter((userId) => {
            const membership = room?.getMember(userId)?.membership;
            return membership !== KnownMembership.Leave && membership !== KnownMembership.Ban;
        });
    }

    private memberEntry(userId: string): RoleMemberEntry {
        const member = this.room?.getMember(userId);
        const mxc = member?.getMxcAvatarUrl();
        return {
            userId,
            name: member?.name || userId,
            avatarUrl: (mxc && mediaFromMxc(mxc).getSquareThumbnailHttp(AVATAR_SIZE)) || undefined,
        };
    }

    private editorState(draft: Draft): RoleEditorState {
        const problem = nameProblem(draft.name);
        const customText = draft.customHex.trim();
        const customHexInvalid = customText !== "" && readHex(customText) === null;

        let members: RoleMemberEntry[] = [];
        let candidates: RoleMemberEntry[] = [];
        if (draft.roleId) {
            const roleId = draft.roleId;
            const holders = new Set(this.membersOf(roleId));
            for (const [userId, assigned] of this.pendingMembers) {
                if (assigned) holders.add(userId);
                else holders.delete(userId);
            }
            members = [...holders].map((userId) => this.memberEntry(userId)).sort(byName);

            const search = draft.memberSearch.trim().toLowerCase();
            if (search) {
                candidates = (this.room?.getJoinedMembers() ?? [])
                    .filter(
                        (member) =>
                            !holders.has(member.userId) &&
                            (member.name.toLowerCase().includes(search) ||
                                member.userId.toLowerCase().includes(search)),
                    )
                    .map((member) => this.memberEntry(member.userId))
                    .sort(byName)
                    .slice(0, MAX_CANDIDATES);
            }
        }

        return {
            roleId: draft.roleId,
            name: draft.name,
            nameProblem: draft.nameTouched ? problem : undefined,
            colour: draft.colour,
            colourShown: draft.colour ? roleColourForThemes(draft.colour) : undefined,
            customHex: draft.customHex,
            customHexInvalid,
            hoist: draft.hoist,
            members,
            memberSearch: draft.memberSearch,
            candidates,
            canSave: problem === undefined && !customHexInvalid,
        };
    }

    private readonly refresh = (): void => {
        const idle = this.writes === 0 && this.reorderTimer === null;
        // Once the server has sent roles other than those the change was made on, they are the truth
        if (this.expected && idle && this.currentRolesEventId() !== this.expected.baseEventId) this.expected = null;

        const roomRoles = this.roomRoles;
        for (const [userId, assigned] of this.pendingMembers) {
            const roleId = this.draft?.roleId;
            const has = !!roleId && (roomRoles?.rolesOf(userId).some((role) => role.id === roleId) ?? false);
            if (has === assigned) this.pendingMembers.delete(userId);
        }

        const roles = this.shownRoles();
        const rows: RoleRow[] = roles.map((role) => ({
            id: role.id,
            name: role.name,
            colour: role.color ? roleColourForThemes(role.color) : undefined,
            hoist: role.hoist,
            memberCount: this.membersOf(role.id).length,
        }));
        const deleting = this.deletingId ? rows.find((row) => row.id === this.deletingId) : undefined;
        const me = this.props.client.getSafeUserId();

        this.snapshot.set({
            roles: rows,
            canAssign: !!this.room?.currentState.maySendStateEvent(MEMBER_ROLES_EVENT_TYPE, me),
            palette: [...ROLE_PALETTE],
            busy: this.writes > 0,
            failed: this.failed,
            editor: this.draft ? this.editorState(this.draft) : undefined,
            deleting: deleting
                ? { id: deleting.id, name: deleting.name, memberCount: deleting.memberCount }
                : undefined,
        });
    };

    /** Sends a change of the roles, showing `expected` until the server has it. */
    private async writeRoles(
        change: (roles: LatticeRole[]) => LatticeRole[],
        expected?: LatticeRole[],
    ): Promise<boolean> {
        if (expected) this.expected = { roles: expected, baseEventId: this.currentRolesEventId() };
        this.writes++;
        this.failed = false;
        this.refresh();
        try {
            await changeRoles(this.props.client, this.props.roomId, change);
            return true;
        } catch (error) {
            logger.warn("Lattice roles: could not save the roles", error);
            this.failed = true;
            this.expected = null;
            return false;
        } finally {
            this.writes--;
            if (!this.isDisposed) this.refresh();
        }
    }

    private draftFields(draft: Draft): RoleFields {
        return { name: draft.name.trim(), color: draft.colour, hoist: draft.hoist };
    }

    public createRole = (): void => {
        this.draft = { name: "", nameTouched: false, customHex: "", hoist: false, memberSearch: "" };
        this.deletingId = null;
        this.failed = false;
        this.pendingMembers.clear();
        this.refresh();
    };

    public editRole = (roleId: string): void => {
        const role = this.shownRoles().find((r) => r.id === roleId);
        if (!role) return;
        this.draft = {
            roleId,
            name: role.name,
            nameTouched: false,
            colour: role.color,
            customHex: role.color ?? "",
            hoist: role.hoist,
            memberSearch: "",
        };
        this.deletingId = null;
        this.failed = false;
        this.pendingMembers.clear();
        this.refresh();
    };

    public closeEditor = (): void => {
        this.draft = null;
        this.deletingId = null;
        this.pendingMembers.clear();
        this.refresh();
    };

    public setName = (name: string): void => {
        if (!this.draft) return;
        this.draft = { ...this.draft, name, nameTouched: true };
        this.refresh();
    };

    public setColour = (colour: string | undefined): void => {
        if (!this.draft) return;
        const hex = colour === undefined ? undefined : readHex(colour);
        if (hex === null) return;
        this.draft = { ...this.draft, colour: hex, customHex: hex ?? "" };
        this.refresh();
    };

    public setCustomHex = (text: string): void => {
        if (!this.draft) return;
        const hex = readHex(text);
        // A colour of one's own is taken as soon as it is a whole colour; clearing the field is no colour
        const colour = hex ?? (text.trim() === "" ? undefined : this.draft.colour);
        this.draft = { ...this.draft, customHex: text, colour };
        this.refresh();
    };

    public setHoist = (hoist: boolean): void => {
        if (!this.draft) return;
        this.draft = { ...this.draft, hoist };
        this.refresh();
    };

    public saveRole = (): void => {
        const draft = this.draft;
        if (!draft) return;
        const state = this.editorState({ ...draft, nameTouched: true });
        if (!state.canSave) {
            this.draft = { ...draft, nameTouched: true };
            this.refresh();
            return;
        }
        const fields = this.draftFields(draft);
        const shown = [...this.shownRoles()];
        if (draft.roleId) {
            const roleId = draft.roleId;
            void this.writeRoles(
                (roles) => withEditedRole(roles, roleId, fields),
                withEditedRole(shown, roleId, fields),
            ).then((saved) => {
                if (saved && this.draft?.roleId === roleId) this.closeEditor();
            });
        } else {
            const roleId = newRoleId([...shown, ...(this.roomRoles?.roles ?? [])].map((role) => role.id));
            void this.writeRoles(
                (roles) => withNewRole(roles, roleId, fields),
                withNewRole(shown, roleId, fields),
            ).then((saved) => {
                // A new role stays open, now as itself, so that members can be given it at once
                if (saved && this.draft && this.draft.roleId === undefined) {
                    this.draft = { ...this.draft, roleId, nameTouched: false };
                    this.refresh();
                }
            });
        }
    };

    public setRoleHoist = (roleId: string, hoist: boolean): void => {
        const role = this.shownRoles().find((r) => r.id === roleId);
        if (!role) return;
        const fields = { name: role.name, color: role.color, hoist };
        void this.writeRoles(
            (roles) => {
                const current = roles.find((r) => r.id === roleId);
                return current
                    ? withEditedRole(roles, roleId, { name: current.name, color: current.color, hoist })
                    : roles;
            },
            withEditedRole(this.shownRoles(), roleId, fields),
        );
    };

    public moveRole = (roleId: string, index: number): void => {
        const shown = [...this.shownRoles()];
        const from = shown.findIndex((role) => role.id === roleId);
        if (from < 0) return;
        const [role] = shown.splice(from, 1);
        shown.splice(Math.max(0, Math.min(shown.length, index)), 0, role);
        this.expected = { roles: shown, baseEventId: this.expected?.baseEventId ?? this.currentRolesEventId() };
        // A run of moves (the arrow keys held down) is sent once, as the order it ends in
        if (this.reorderTimer) clearTimeout(this.reorderTimer);
        this.reorderTimer = setTimeout(() => {
            this.reorderTimer = null;
            const order = this.shownRoles().map((r) => r.id);
            void this.writeRoles((roles) => withRoleOrder(roles, order));
        }, REORDER_DELAY_MS);
        this.refresh();
    };

    public askDeleteRole = (roleId: string): void => {
        this.deletingId = roleId;
        this.refresh();
    };

    public cancelDeleteRole = (): void => {
        this.deletingId = null;
        this.refresh();
    };

    public confirmDeleteRole = (): void => {
        const roleId = this.deletingId;
        if (!roleId) return;
        this.deletingId = null;
        if (this.draft?.roleId === roleId) this.draft = null;
        void this.writeRoles((roles) => withoutRole(roles, roleId), withoutRole(this.shownRoles(), roleId));
    };

    public setMemberSearch = (memberSearch: string): void => {
        if (!this.draft) return;
        this.draft = { ...this.draft, memberSearch };
        this.refresh();
    };

    private setMember(userId: string, assigned: boolean): void {
        const roleId = this.draft?.roleId;
        if (!roleId) return;
        this.pendingMembers.set(userId, assigned);
        this.writes++;
        this.failed = false;
        this.refresh();
        setMemberRole(this.props.client, this.props.roomId, userId, roleId, assigned)
            .catch((error) => {
                logger.warn(`Lattice roles: could not change role ${roleId} of ${userId}`, error);
                this.pendingMembers.delete(userId);
                this.failed = true;
            })
            .finally(() => {
                this.writes--;
                if (!this.isDisposed) this.refresh();
            });
    }

    public addMember = (userId: string): void => this.setMember(userId, true);

    public removeMember = (userId: string): void => this.setMember(userId, false);
}
