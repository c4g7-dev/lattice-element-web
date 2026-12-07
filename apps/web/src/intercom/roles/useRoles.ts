/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { useCallback, useSyncExternalStore } from "react";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { type RoleColour } from "@element-hq/web-shared-components";

import { RoleStore, type RoomRoles } from "./RoleStore";

const noSubscription = (): (() => void) => () => {};

/** Subscribes to what applies to a room, where there is a client and a room. */
function useRoomSubscription(
    client: MatrixClient | undefined,
    roomId: string | undefined,
): (listener: () => void) => () => void {
    return useCallback(
        (listener: () => void) =>
            client && roomId ? RoleStore.forClient(client).subscribe(roomId, listener) : noSubscription(),
        [client, roomId],
    );
}

/**
 * A member's colour from their roles in a room, kept up to date; undefined where no coloured
 * role of theirs applies (and so where there are no roles at all), so they keep Element's.
 * Without a client (a view drawn outside the logged-in app) it is undefined.
 */
export function useRoleColour(
    client: MatrixClient | undefined,
    roomId: string | undefined,
    userId: string | undefined,
): RoleColour | undefined {
    const subscribe = useRoomSubscription(client, roomId);
    const getColour = (): RoleColour | undefined =>
        (client && roomId && userId ? RoleStore.forClient(client).getMemberColour(roomId, userId) : null) ?? undefined;
    // The same value for a static render (the chat's HTML export draws tiles with renderToStaticMarkup)
    return useSyncExternalStore(subscribe, getColour, getColour);
}

/** The roles that apply to a room and who has them, kept up to date; null where none apply. */
export function useAppliedRoles(client: MatrixClient | undefined, roomId: string | undefined): RoomRoles | null {
    const subscribe = useRoomSubscription(client, roomId);
    const getRoles = (): RoomRoles | null =>
        client && roomId ? RoleStore.forClient(client).getAppliedRoles(roomId) : null;
    return useSyncExternalStore(subscribe, getRoles, getRoles);
}
