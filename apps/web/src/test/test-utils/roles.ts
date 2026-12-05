/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    EventType,
    type MatrixClient,
    MatrixEvent,
    Room,
    RoomEvent,
    RoomStateEvent,
    TypedEventEmitter,
} from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { vi } from "vitest";

/** The user the made-up rooms of the roles tests belong to. */
export const ME = "@me:example.org";

let eventCount = 0;

/** A state event, as a sync would bring it. */
export function mkStateEvent(roomId: string, type: string, content: object, stateKey = "", sender = ME): MatrixEvent {
    return new MatrixEvent({
        type,
        room_id: roomId,
        sender,
        state_key: stateKey,
        content: { ...content },
        event_id: `$roles-${++eventCount}`,
        origin_server_ts: eventCount,
    });
}

/**
 * A client for the roles tests: real rooms in a map, an event emitter, and `sendStateEvent`
 * that puts the event into the room's state and emits it, as a sync would.
 */
export class RolesTestClient extends TypedEventEmitter<string, Record<string, (...args: unknown[]) => void>> {
    public readonly rooms = new Map<string, Room>();
    public readonly sendStateEvent = vi.fn(async (roomId: string, type: string, content: object, stateKey = "") => {
        this.setState(roomId, type, content, stateKey);
        return { event_id: `$${Math.random()}` };
    });

    public getRoom = (roomId: string): Room | null => this.rooms.get(roomId) ?? null;
    public getRooms = (): Room[] => [...this.rooms.values()];
    public getSafeUserId = (): string => ME;
    public getUserId = (): string => ME;

    /** Makes a room the user has joined (or not), a space if `space`. */
    public addRoom(roomId: string, { space = false, joined = true } = {}): Room {
        const room = new Room(roomId, this as unknown as MatrixClient, ME);
        room.currentState.setStateEvents([
            mkStateEvent(roomId, EventType.RoomCreate, {
                creator: ME,
                room_version: "10",
                ...(space ? { type: "m.space" } : {}),
            }),
            mkStateEvent(
                roomId,
                EventType.RoomMember,
                { membership: joined ? KnownMembership.Join : KnownMembership.Leave },
                ME,
            ),
        ]);
        room.updateMyMembership(joined ? KnownMembership.Join : KnownMembership.Leave);
        this.rooms.set(roomId, room);
        return room;
    }

    /** Puts a state event into a room's state and emits it on the client, as a sync would. */
    public setState(roomId: string, type: string, content: object, stateKey = ""): MatrixEvent {
        const event = mkStateEvent(roomId, type, content, stateKey);
        const room = this.rooms.get(roomId)!;
        room.currentState.setStateEvents([event]);
        this.emit(RoomStateEvent.Events, event, room.currentState, null);
        if (type === EventType.RoomMember) {
            this.emit(RoomStateEvent.Members, event, room.currentState, room.currentState.getMember(stateKey));
        }
        return event;
    }

    /** Changes whether the user is in a room, and says so as the client would. */
    public setMyMembership(roomId: string, joined: boolean): void {
        const room = this.rooms.get(roomId)!;
        room.updateMyMembership(joined ? KnownMembership.Join : KnownMembership.Leave);
        this.emit(RoomEvent.MyMembership, room, joined ? KnownMembership.Join : KnownMembership.Leave);
    }

    /** This, as the client it stands in for. */
    public get asClient(): MatrixClient {
        return this as unknown as MatrixClient;
    }
}

/** Waits for the store's notifications, which it sends at the end of the task. */
export async function flushRoleNotifications(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
}
