/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX, type ReactNode } from "react";
import { type Room } from "matrix-js-sdk/src/matrix";

import { _t } from "../../languageHandler";
import { type Tab } from "../../components/structures/TabbedView";
import { UserTab } from "../../components/views/dialogs/UserTab";
import RoomAvatar from "../../components/views/avatars/RoomAvatar";
import { useRoomName } from "../../hooks/useRoomName";

/** The groups of User settings' menu, in the order they come. */
enum UserSettingsGroup {
    User = "user",
    App = "app",
    Lattice = "lattice",
}

/** The tabs about the person and their account; the others are about the app, and Lattice's own last. */
const USER_GROUP_TABS = new Set<string>([
    UserTab.Account,
    UserTab.SessionManager,
    UserTab.Appearance,
    UserTab.Notifications,
    UserTab.Preferences,
    UserTab.Keyboard,
    UserTab.Sidebar,
    UserTab.Voice,
    UserTab.Security,
    UserTab.Encryption,
]);

function groupOf(tabId: string): UserSettingsGroup {
    if (tabId === UserTab.Intercom) return UserSettingsGroup.Lattice;
    return USER_GROUP_TABS.has(tabId) ? UserSettingsGroup.User : UserSettingsGroup.App;
}

function groupHeading(group: UserSettingsGroup): string {
    switch (group) {
        case UserSettingsGroup.User:
            return _t("intercom|settings|group_user");
        case UserSettingsGroup.App:
            return _t("intercom|settings|group_app");
        case UserSettingsGroup.Lattice:
            return _t("intercom|settings|group_lattice");
    }
}

/**
 * The headings of User settings' menu (TabbedView's `tabHeading`): "User settings" above the first
 * tab of the person and their account, "App settings" above the first of the app's, "Lattice" above
 * Lattice's own.
 */
export function userSettingsHeading(tab: Tab<string>, previous: Tab<string> | undefined): ReactNode {
    const group = groupOf(tab.id);
    if (previous && groupOf(previous.id) === group) return null;
    return groupHeading(group);
}

/** The space's or room's avatar and name, at the top of the menu of its settings. */
export function RoomSettingsMenuHeading({ room }: { room: Room }): JSX.Element {
    const name = useRoomName(room);
    return (
        <span className="mx_SettingsLayer_roomHeading">
            {/* The settings are named after the room already: the avatar only shows it */}
            <span className="mx_SettingsLayer_roomAvatar" aria-hidden={true}>
                <RoomAvatar room={room} size="20px" />
            </span>
            <span className="mx_SettingsLayer_roomName" title={name}>
                {name}
            </span>
        </span>
    );
}

/**
 * The heading of Space and Room settings' menu (TabbedView's `tabHeading`): the space's or room's
 * avatar and name, above the first tab.
 */
export function roomSettingsHeading(room: Room): (tab: Tab<string>, previous: Tab<string> | undefined) => ReactNode {
    return (_tab, previous) => (previous ? null : <RoomSettingsMenuHeading room={room} />);
}
