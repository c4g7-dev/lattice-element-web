/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { ClientEvent, type MatrixClient, type Room, RoomEvent, SyncState } from "matrix-js-sdk/src/matrix";
import { KnownMembership, type Membership } from "matrix-js-sdk/src/types";
import { logger } from "matrix-js-sdk/src/logger";

import { hasWelcomeToShow } from "./LatticeWelcome";
import { hasSeenWelcome, markWelcomeSeen } from "./WelcomeSeen";

/** What deciding when to show a welcome screen needs of the app. */
export interface WelcomeOnceDeps {
    /** The space that is open, or a key that is not a space's (Home, People…) */
    activeSpace: () => string | undefined;
    /** Calls back when another space is opened; returns what stops it */
    onActiveSpaceChange: (listener: () => void) => () => void;
    /** Whether a call is ringing or a dialog is open: then the welcome screen waits for the next time */
    isBusy: () => boolean;
    /** Shows the welcome screen of a space */
    show: (space: Room) => void;
    /** Where this device notes that it has marked the spaces it was in before the welcome screens came */
    storage: Pick<Storage, "getItem" | "setItem">;
    now: () => number;
}

/** The key under which a device notes, per account, that the spaces joined before the welcome screens are marked. */
export function firstStartKey(userId: string): string {
    return `mx_lattice_welcome_marked_${userId}`;
}

/**
 * Shows a space's welcome screen once per space and account (spec-welcome.md): the first time the
 * space is opened after the user joined it, where it has one to show. What was seen is kept in the
 * account data `io.lattice.welcome_seen`, so a space welcomed on one device is not welcomed on
 * another, and leaving a space removes nothing.
 *
 * Nothing happens before the first sync with the server is done. On the first start of an app
 * that has welcome screens, every space the user is in already is marked as seen, without showing
 * anything. While a call is ringing or a dialog is open, nothing is shown nor marked: the welcome
 * screen waits for the next time the space is opened.
 */
export class WelcomeOnce {
    private ready = false;
    private stopped = false;
    /** Spaces marked in this session, whose mark the account data may not hold yet */
    private readonly marked = new Set<string>();
    private stopActiveSpace?: () => void;

    public constructor(
        private readonly client: MatrixClient,
        private readonly deps: WelcomeOnceDeps,
    ) {}

    public start(): void {
        const synced = this.client.getSyncState() === SyncState.Syncing;
        this.client.on(RoomEvent.MyMembership, this.onMyMembership);
        if (synced) {
            void this.onSynced();
        } else {
            this.client.on(ClientEvent.Sync, this.onSync);
        }
    }

    public stop(): void {
        this.stopped = true;
        this.stopActiveSpace?.();
        this.client.off(RoomEvent.MyMembership, this.onMyMembership);
        this.client.off(ClientEvent.Sync, this.onSync);
    }

    /** Whether the first sync with the server is done and the spaces of before are marked. */
    public get isReady(): boolean {
        return this.ready;
    }

    /** The first sync with the server, not the one from the cache (which is only Prepared). */
    private readonly onSync = (state: SyncState): void => {
        if (state !== SyncState.Syncing) return;
        this.client.off(ClientEvent.Sync, this.onSync);
        void this.onSynced();
    };

    private async onSynced(): Promise<void> {
        if (this.stopped) return;
        const key = firstStartKey(this.client.getSafeUserId());
        if (!this.deps.storage.getItem(key)) await this.markSpacesOfBefore(key);
        if (this.stopped) return;
        this.ready = true;
        // Only now: nothing is shown before, so what tells the open space is not needed earlier
        this.stopActiveSpace = this.deps.onActiveSpaceChange(this.check);
        this.check();
    }

    /** The first start of an app with welcome screens: the spaces the user is in count as seen. */
    private async markSpacesOfBefore(key: string): Promise<void> {
        const spaceIds = this.client
            .getRooms()
            .filter((room) => room.isSpaceRoom() && room.getMyMembership() === KnownMembership.Join)
            .map((room) => room.roomId);
        for (const spaceId of spaceIds) this.marked.add(spaceId);
        try {
            await markWelcomeSeen(this.client, spaceIds, this.deps.now());
            this.deps.storage.setItem(key, String(this.deps.now()));
        } catch (error) {
            // The next start tries again; until then the spaces stay marked in this session
            logger.warn("Lattice welcome: could not mark the spaces joined before the welcome screens", error);
        }
    }

    private readonly onMyMembership = (room: Room, membership: Membership): void => {
        // A space that is open is joined: it is opened as one the user is in
        if (membership === KnownMembership.Join && room.roomId === this.deps.activeSpace()) this.check();
    };

    /** Shows the welcome screen of the open space if it is its time. */
    private readonly check = (): void => {
        if (!this.ready || this.stopped) return;
        const spaceId = this.deps.activeSpace();
        if (!spaceId) return;
        const space = this.client.getRoom(spaceId);
        if (!space?.isSpaceRoom() || space.getMyMembership() !== KnownMembership.Join) return;
        if (this.marked.has(spaceId) || hasSeenWelcome(this.client, spaceId)) return;
        if (!hasWelcomeToShow(space)) return;
        // Not over a ringing call or another dialog: next time the space is opened
        if (this.deps.isBusy()) return;

        this.marked.add(spaceId);
        markWelcomeSeen(this.client, [spaceId], this.deps.now()).catch((error) =>
            logger.warn(`Lattice welcome: could not note ${spaceId} as seen`, error),
        );
        this.deps.show(space);
    };
}
