/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    EventType,
    type MatrixClient,
    type MatrixEvent,
    type Room,
    RoomEvent,
    RoomStateEvent,
} from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { type RoleColour } from "@element-hq/web-shared-components";

import {
    type LatticeRole,
    MEMBER_ROLES_EVENT_TYPE,
    memberColour,
    parseMemberRoleIds,
    parseRoles,
    ROLES_EVENT_TYPE,
    rolesNamed,
    userIdFromMemberRolesStateKey,
} from "./LatticeRoles";
import { roleColourForThemes } from "./RoleColour";
import { findRolesRoom } from "./RoleResolution";

const NO_ROLES: readonly LatticeRole[] = Object.freeze([]);

/**
 * The roles of one room (a space, or a room that belongs to no space) and who has which, read
 * from its state once and kept until either event changes. What is asked for per member (their
 * roles, their colour) is worked out the first time and kept as well, as the same objects, so
 * the many sender names of a timeline cost one lookup each.
 */
export class RoomRoles {
    /** The roles in rank order, the highest first */
    public readonly roles: readonly LatticeRole[];
    private assignments?: Map<string, readonly LatticeRole[]>;
    private readonly colours = new Map<string, RoleColour | null>();

    public constructor(public readonly room: Room) {
        this.roles = parseRoles(room.currentState?.getStateEvents(ROLES_EVENT_TYPE, "")?.getContent());
    }

    /** The room whose events these are. */
    public get roomId(): string {
        return this.room.roomId;
    }

    /** The roles that are shown as their own group in the member list, in rank order. */
    public get hoisted(): LatticeRole[] {
        return this.roles.filter((role) => role.hoist);
    }

    /** Who has which known roles, read from every `io.lattice.member_roles` of the room. */
    private getAssignments(): Map<string, readonly LatticeRole[]> {
        if (!this.assignments) {
            this.assignments = new Map();
            if (this.roles.length > 0) {
                for (const event of this.room.currentState?.getStateEvents(MEMBER_ROLES_EVENT_TYPE) ?? []) {
                    const userId = userIdFromMemberRolesStateKey(event.getStateKey());
                    if (!userId) continue;
                    const roles = rolesNamed(this.roles, parseMemberRoleIds(event.getContent()));
                    if (roles.length > 0) this.assignments.set(userId, roles);
                }
            }
        }
        return this.assignments;
    }

    /** A user's roles, in rank order; ids of roles that do not exist are left out. */
    public rolesOf(userId: string): readonly LatticeRole[] {
        return this.getAssignments().get(userId) ?? NO_ROLES;
    }

    /** The users that have the role `roleId`. */
    public membersOf(roleId: string): string[] {
        const members: string[] = [];
        for (const [userId, roles] of this.getAssignments()) {
            if (roles.some((role) => role.id === roleId)) members.push(userId);
        }
        return members;
    }

    /** A user's colour: that of their highest-ranked role with a colour, or null. */
    public colourOf(userId: string): RoleColour | null {
        let colour = this.colours.get(userId);
        if (colour === undefined) {
            const hex = memberColour(this.rolesOf(userId));
            colour = hex ? roleColourForThemes(hex) : null;
            this.colours.set(userId, colour);
        }
        return colour;
    }
}

type Listener = () => void;

/**
 * Which roles apply to which room, kept per room and worked out again only when something they
 * depend on changes: either roles event in the room that holds them, the parents of a room
 * (`m.space.parent`, `m.space.child`) or the spaces the user is in. Views ask it for a room and
 * subscribe to that room; they hear of a change when something that room's roles depend on did.
 */
export class RoleStore {
    private static readonly stores = new WeakMap<MatrixClient, RoleStore>();

    /** The store of a client, made the first time it is asked for. */
    public static forClient(client: MatrixClient): RoleStore {
        let store = RoleStore.stores.get(client);
        if (!store) {
            store = new RoleStore(client);
            RoleStore.stores.set(client, store);
        }
        return store;
    }

    /** Per room, the room whose roles apply to it, or null for none */
    private readonly resolved = new Map<string, string | null>();
    /** Per room, its own roles and assignments */
    private readonly rooms = new Map<string, RoomRoles>();
    private readonly listeners = new Map<string, Set<Listener>>();
    /** Rooms whose listeners are to be told, at the end of the current task */
    private pending: Set<string> | null = null;

    public constructor(private readonly client: MatrixClient) {
        client.on(RoomStateEvent.Events, this.onStateEvent);
        client.on(RoomEvent.MyMembership, this.onMyMembership);
    }

    /** Stops listening to the client. */
    public destroy(): void {
        this.client.off(RoomStateEvent.Events, this.onStateEvent);
        this.client.off(RoomEvent.MyMembership, this.onMyMembership);
        this.listeners.clear();
        RoleStore.stores.delete(this.client);
    }

    /** The room's own roles and assignments, whether or not they are the ones that apply to it. */
    public getRoomRoles(roomId: string): RoomRoles | null {
        let roles = this.rooms.get(roomId);
        if (!roles) {
            const room = this.client.getRoom(roomId);
            if (!room) return null;
            roles = new RoomRoles(room);
            this.rooms.set(roomId, roles);
        }
        return roles;
    }

    /** The roles that apply to a room, with the assignments that go with them, or null for none. */
    public getAppliedRoles(roomId: string): RoomRoles | null {
        let sourceId = this.resolved.get(roomId);
        if (sourceId === undefined) {
            try {
                sourceId = findRolesRoom(this.client, roomId)?.roomId ?? null;
            } catch (error) {
                // Roles only colour names: whatever goes wrong here must not stop a room from being drawn
                logger.warn(`Lattice roles: could not work out the roles of ${roomId}`, error);
                sourceId = null;
            }
            this.resolved.set(roomId, sourceId);
        }
        if (sourceId === null) return null;
        const roles = this.getRoomRoles(sourceId);
        return roles && roles.roles.length > 0 ? roles : null;
    }

    /** A member's roles in a room, in rank order. */
    public getMemberRoles(roomId: string, userId: string): readonly LatticeRole[] {
        return this.getAppliedRoles(roomId)?.rolesOf(userId) ?? NO_ROLES;
    }

    /** A member's colour in a room from their roles, or null where they keep Element's. */
    public getMemberColour(roomId: string, userId: string): RoleColour | null {
        return this.getAppliedRoles(roomId)?.colourOf(userId) ?? null;
    }

    /**
     * Calls `listener` whenever what applies to `roomId` may have changed: its roles, who has
     * them, or who may change them. Returns the function that stops it.
     */
    public subscribe(roomId: string, listener: Listener): () => void {
        let set = this.listeners.get(roomId);
        if (!set) {
            set = new Set();
            this.listeners.set(roomId, set);
        }
        set.add(listener);
        return () => {
            set.delete(listener);
            if (set.size === 0 && this.listeners.get(roomId) === set) this.listeners.delete(roomId);
        };
    }

    private notify(roomIds: Iterable<string>): void {
        if (!this.pending) {
            this.pending = new Set();
            // One sync can bring many of these events; the views hear of them once
            queueMicrotask(this.flush);
        }
        for (const roomId of roomIds) this.pending.add(roomId);
    }

    private readonly flush = (): void => {
        const pending = this.pending;
        this.pending = null;
        for (const roomId of pending ?? []) {
            for (const listener of this.listeners.get(roomId) ?? []) listener();
        }
    };

    /** Tells every room that is listened to. */
    private notifyAll(): void {
        this.notify(this.listeners.keys());
    }

    /** Tells the room itself and the rooms that take their roles from it. */
    private notifyUsersOf(sourceId: string): void {
        const rooms = [sourceId];
        for (const roomId of this.listeners.keys()) {
            const resolved = this.resolved.get(roomId);
            if (resolved === undefined || resolved === sourceId) rooms.push(roomId);
        }
        this.notify(rooms);
    }

    private readonly onStateEvent = (event: MatrixEvent): void => {
        const roomId = event.getRoomId();
        if (!roomId) return;
        switch (event.getType()) {
            case ROLES_EVENT_TYPE:
                // Whether a room has roles decides where its children take theirs from
                this.rooms.delete(roomId);
                this.resolved.clear();
                this.notifyAll();
                break;
            case MEMBER_ROLES_EVENT_TYPE:
                this.rooms.delete(roomId);
                this.notifyUsersOf(roomId);
                break;
            case EventType.RoomPowerLevels:
                // Who may edit the roles or give them
                this.notifyUsersOf(roomId);
                break;
            case EventType.SpaceParent:
                this.resolved.delete(roomId);
                this.notify([roomId]);
                break;
            case EventType.SpaceChild: {
                const childId = event.getStateKey();
                if (childId) {
                    this.resolved.delete(childId);
                    this.notify([childId]);
                }
                break;
            }
        }
    };

    private readonly onMyMembership = (room: Room): void => {
        // Joining or leaving a space changes which parents count
        this.rooms.delete(room.roomId);
        this.resolved.clear();
        this.notifyAll();
    };
}
