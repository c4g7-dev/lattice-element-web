/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, useSyncExternalStore } from "react";
import { Text } from "@vector-im/compound-web";
import { Flex, Box } from "@element-hq/web-shared-components";

import RoomAvatar from "../components/views/avatars/RoomAvatar";
import WithPresenceIndicator from "../components/views/avatars/WithPresenceIndicator";
import { useMatrixClientContext } from "../contexts/MatrixClientContext";
import { _t } from "../languageHandler";

let coveredRoomId: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};
const getSnapshot = (): string | null => coveredRoomId;
const set = (roomId: string | null): void => {
    if (coveredRoomId === roomId) return;
    coveredRoomId = roomId;
    for (const listener of listeners) listener();
};

/**
 * Lattice: the room a switch is on its way to, while the room view still shows the room left (see
 * MatrixChat.viewRoom). Set in the click, it is drawn in the click's own frame.
 */
export const roomSwitchCover = {
    /** Covers the room view with the room asked for, until {@link hide} */
    show: (roomId: string): void => set(roomId),
    /** Takes the cover off, in the same frame as what is drawn instead */
    hide: (): void => set(null),
    /** The room covered with, if any */
    get roomId(): string | null {
        return coveredRoomId;
    },
};

/**
 * Lattice: what a click on a room answers with in its own frame, before the room is drawn (which
 * takes the next one or more): the room's header as RoomHeader draws it (its avatar and name, at
 * the same place) over the empty timeline, hiding the room left. A faint skeleton comes up in it
 * only when the room takes long to draw. Cheap to draw: no timeline, composer or right panel.
 */
export function RoomSwitchCover(): JSX.Element | null {
    const roomId = useSyncExternalStore(subscribe, getSnapshot);
    const client = useMatrixClientContext();
    const room = roomId ? client.getRoom(roomId) : null;
    if (!room) return null;

    return (
        <div className="mx_RoomSwitchCover" aria-hidden="true" data-testid="room-switch-cover">
            <Flex as="header" align="center" gap="var(--cpd-space-3x)" className="mx_RoomHeader light-panel">
                <WithPresenceIndicator room={room}>
                    <RoomAvatar room={room} size="40px" />
                </WithPresenceIndicator>
                <div className="mx_RoomHeader_infoWrapper">
                    <Box flex="1" className="mx_RoomHeader_info">
                        <Text as="div" size="lg" weight="semibold" dir="auto" className="mx_RoomHeader_heading">
                            <span className="mx_RoomHeader_truncated mx_lineClamp">
                                {room.name || _t("common|unnamed_room")}
                            </span>
                        </Text>
                    </Box>
                </div>
            </Flex>
            <div className="mx_RoomSwitchCover_timeline">
                <div className="mx_RoomSwitchCover_row" />
                <div className="mx_RoomSwitchCover_row" />
                <div className="mx_RoomSwitchCover_row" />
            </div>
        </div>
    );
}
