/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type HierarchyRoom, type MatrixClient, MatrixError, RoomType } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { logger } from "matrix-js-sdk/src/logger";
import { type WelcomeChannelKind } from "@element-hq/web-shared-components";

import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { type JoinRoomReadyPayload } from "../../dispatcher/payloads/JoinRoomReadyPayload";
import { type ViewRoomPayload } from "../../dispatcher/payloads/ViewRoomPayload";
import { _t } from "../../languageHandler";
import { isVideoRoom } from "../../utils/video-rooms";

/** What the welcome screen says of a channel besides its title. */
export interface ChannelInfo {
    /** Its own name, e.g. "hello"; undefined where it is not known */
    name?: string;
    kind: WelcomeChannelKind;
    /** Whether it is a space rather than a channel */
    isSpace: boolean;
}

/** The kinds of room a voice channel is, as Lattice's room list counts them (see isVideoRoom). */
const VOICE_ROOM_TYPES: ReadonlySet<string> = new Set([RoomType.ElementVideo, RoomType.UnstableCall]);

/** What the client itself knows of a room, where it knows the room. */
export function knownChannelInfo(client: MatrixClient, roomId: string): ChannelInfo | undefined {
    const room = client.getRoom(roomId);
    if (!room) return undefined;
    return {
        // A room the client knows only by its ID is not named after it
        name: room.name && room.name !== roomId ? room.name : undefined,
        kind: isVideoRoom(room) ? "voice" : "text",
        isSpace: room.isSpaceRoom(),
    };
}

/** What the space's hierarchy says of a room. */
export function hierarchyChannelInfo(room: HierarchyRoom): ChannelInfo {
    return {
        name: room.name || room.canonical_alias || undefined,
        kind: room.room_type && VOICE_ROOM_TYPES.has(room.room_type) ? "voice" : "text",
        isSpace: room.room_type === RoomType.Space,
    };
}

/**
 * What the server says of the children of a space, rooms the user is not in included: one level of
 * its hierarchy. Empty where it cannot be had.
 */
export async function loadChildrenInfo(client: MatrixClient, spaceId: string): Promise<Map<string, ChannelInfo>> {
    const info = new Map<string, ChannelInfo>();
    try {
        const { rooms } = await client.getRoomHierarchy(spaceId, 100, 1);
        for (const room of rooms) {
            if (room.room_id !== spaceId) info.set(room.room_id, hierarchyChannelInfo(room));
        }
    } catch (error) {
        logger.warn(`Lattice welcome: could not read the hierarchy of ${spaceId}`, error);
    }
    return info;
}

/** What to say of a channel: what the client knows of it, else what the hierarchy says. */
export function channelInfo(
    client: MatrixClient,
    roomId: string,
    hierarchy?: ReadonlyMap<string, ChannelInfo>,
): ChannelInfo {
    const known = knownChannelInfo(client, roomId);
    const listed = hierarchy?.get(roomId);
    if (known && (known.name || !listed)) return known;
    return listed ?? { kind: "text", isSpace: false };
}

/** Whether the user is in a room. */
export function isJoined(client: MatrixClient, roomId: string): boolean {
    return client.getRoom(roomId)?.getMyMembership() === KnownMembership.Join;
}

/**
 * Joins a channel of a space through the servers of the space's `m.space.child`, as the space's
 * room directory does (`joinRoom` of SpaceHierarchy.tsx), but leaving the error to the caller, which
 * shows it under the channel's row rather than in a dialog.
 * @returns whether the channel was joined: a guest is asked to register instead
 */
export async function joinWelcomeChannel(client: MatrixClient, roomId: string, viaServers: string[]): Promise<boolean> {
    if (client.isGuest()) {
        defaultDispatcher.dispatch({ action: "require_registration" });
        return false;
    }
    await client.joinRoom(roomId, { viaServers });
    defaultDispatcher.dispatch<JoinRoomReadyPayload>({
        action: Action.JoinRoomReady,
        roomId,
        metricsTrigger: "SpaceHierarchy",
    });
    return true;
}

/** Opens a channel. */
export function viewChannel(roomId: string): void {
    defaultDispatcher.dispatch<ViewRoomPayload>({
        action: Action.ViewRoom,
        room_id: roomId,
        metricsTrigger: undefined,
    });
}

/** What to show under a channel that could not be joined. */
export function joinErrorText(error: unknown): string {
    const reason = error instanceof MatrixError ? error.data?.error : undefined;
    return reason ? _t("intercom|welcome|join_failed_reason", { reason }) : _t("intercom|welcome|join_failed");
}
