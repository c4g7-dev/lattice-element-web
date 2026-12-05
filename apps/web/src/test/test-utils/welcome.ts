/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { ClientEvent, EventType, type HierarchyRoom, MatrixEvent, SyncState } from "matrix-js-sdk/src/matrix";
import { vi } from "vitest";

import { RolesTestClient } from "./roles";

export { ME } from "./roles";

/**
 * A client for the welcome screen's tests: that of the roles tests, with account data that a
 * write puts in place and emits as a sync would, a sync state, `joinRoom` and the hierarchy of a
 * space.
 */
export class WelcomeTestClient extends RolesTestClient {
    private readonly accountData = new Map<string, MatrixEvent>();
    private syncState: SyncState | null = SyncState.Syncing;
    /** The rooms `getRoomHierarchy` lists, as the server would describe them */
    public hierarchy: HierarchyRoom[] = [];

    public readonly setAccountData = vi.fn(async (type: string, content: object) => {
        this.putAccountData(type, content);
        return {};
    });

    public readonly joinRoom = vi.fn(async (roomId: string, _opts?: { viaServers?: string[] }) => {
        if (!this.rooms.has(roomId)) this.addRoom(roomId);
        this.setMyMembership(roomId, true);
        return this.rooms.get(roomId)!;
    });

    public readonly getRoomHierarchy = vi.fn(async (_spaceId: string) => ({ rooms: this.hierarchy }));

    public getAccountData = (type: string): MatrixEvent | undefined => this.accountData.get(type);
    public getSyncState = (): SyncState | null => this.syncState;
    public isInitialSyncComplete = (): boolean =>
        this.syncState === SyncState.Prepared || this.syncState === SyncState.Syncing;
    public isGuest = (): boolean => false;
    public mxcUrlToHttp = (mxc: string): string => `https://example.org/_matrix/media/v3/download/${mxc.slice(6)}`;

    /** Puts account data in place and emits it, as a sync would. */
    public putAccountData(type: string, content: object): void {
        const previous = this.accountData.get(type);
        const event = new MatrixEvent({ type, content: { ...content } });
        this.accountData.set(type, event);
        this.emit(ClientEvent.AccountData, event, previous);
    }

    /** Changes the sync state and says so, as the client would. */
    public setSyncState(state: SyncState | null, previous: SyncState | null = this.syncState): void {
        this.syncState = state;
        this.emit(ClientEvent.Sync, state, previous);
    }

    /** Makes `roomId` a child of `spaceId`, through `via`. */
    public addChild(spaceId: string, roomId: string, via: string[] = ["example.org"]): void {
        this.setState(spaceId, EventType.SpaceChild, { via }, roomId);
    }

    /** Gives a room a name, as its state would. */
    public setName(roomId: string, name: string): void {
        this.setState(roomId, EventType.RoomName, { name });
        this.rooms.get(roomId)!.recalculate();
    }
}
