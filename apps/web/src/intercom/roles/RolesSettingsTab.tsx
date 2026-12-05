/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import { type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { RolesSettingsView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";

import { _t } from "../../languageHandler";
import SettingsTab from "../../components/views/settings/tabs/SettingsTab";
import { SettingsSection } from "../../components/views/settings/shared/SettingsSection";
import { RolesSettingsViewModel } from "../../viewmodels/intercom/RolesSettingsViewModel";
import DMRoomMap from "../../utils/DMRoomMap";
import { renderIntercomAvatar } from "../Avatar";
import { ROLES_EVENT_TYPE } from "./LatticeRoles";
import { belongsToSpace, hasOwnRoles } from "./RoleResolution";

/**
 * Whether a room's settings have a Roles tab: a space has one, and so has a room that belongs to
 * no space (or already has roles of its own), but not a conversation with one person; and only
 * for users the power levels allow to send `io.lattice.roles` there.
 */
export function hasRolesTab(client: MatrixClient, room: Room): boolean {
    try {
        if (!room.currentState.maySendStateEvent(ROLES_EVENT_TYPE, client.getSafeUserId())) return false;
        if (room.isSpaceRoom()) return true;
        if (DMRoomMap.shared()?.getUserIdForRoomId(room.roomId)) return false;
        return hasOwnRoles(room) || !belongsToSpace(client, room);
    } catch (error) {
        // Whatever goes wrong here must not keep the room's settings from opening
        logger.warn(`Lattice roles: could not tell whether ${room.roomId} has a Roles tab`, error);
        return false;
    }
}

interface Props {
    client: MatrixClient;
    /** The space, or the room that belongs to no space */
    room: Room;
}

/** Settings → Roles of a space, or of a room that belongs to no space. */
export function RolesSettingsTab({ client, room }: Readonly<Props>): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(() => new RolesSettingsViewModel({ client, roomId: room.roomId }));
    return (
        <SettingsTab>
            <SettingsSection heading={_t("intercom|roles|title")}>
                <RolesSettingsView vm={vm} renderAvatar={renderIntercomAvatar} />
            </SettingsSection>
        </SettingsTab>
    );
}
