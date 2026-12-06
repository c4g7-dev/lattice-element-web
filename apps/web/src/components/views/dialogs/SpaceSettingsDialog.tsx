/*
Copyright 2024 New Vector Ltd.
Copyright 2021 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { useMemo } from "react";
import { type Room, type MatrixClient } from "matrix-js-sdk/src/matrix";
import {
    AdminIcon,
    AdvancedSettingsIcon,
    RaisedHandSolidIcon,
    SettingsSolidIcon,
    UserProfileIcon,
    VisibilityOnIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";

import { _t, _td } from "../../../languageHandler";
import BaseDialog from "./BaseDialog";
import { SETTINGS_LAYER_ICONS_ONLY_BELOW, useSettingsLayer } from "../../../intercom/settings/SettingsLayer";
import { roomSettingsHeading } from "../../../intercom/settings/SettingsMenuHeadings";
import defaultDispatcher from "../../../dispatcher/dispatcher";
import { useDispatcher } from "../../../hooks/useDispatcher";
import TabbedView, { Tab } from "../../structures/TabbedView";
import SpaceSettingsGeneralTab from "../spaces/SpaceSettingsGeneralTab";
import SpaceSettingsVisibilityTab from "../spaces/SpaceSettingsVisibilityTab";
import SettingsStore from "../../../settings/SettingsStore";
import { UIFeature } from "../../../settings/UIFeature";
import { invitesSettingsTab } from "../../../intercom/invites/InviteLinksSettingsTab";
import AdvancedRoomSettingsTab from "../settings/tabs/room/AdvancedRoomSettingsTab";
import RolesRoomSettingsTab from "../settings/tabs/room/RolesRoomSettingsTab";
import { Action } from "../../../dispatcher/actions";
import { type NonEmptyArray } from "../../../@types/common";
import { hasRolesTab, RolesSettingsTab } from "../../../intercom/roles/RolesSettingsTab";
import { hasWelcomeTab, WelcomeSettingsTab } from "../../../intercom/welcome/WelcomeSettingsTab";

export enum SpaceSettingsTab {
    General = "SPACE_GENERAL_TAB",
    Visibility = "SPACE_VISIBILITY_TAB",
    // Lattice: the space's invite links
    LatticeInvites = "SPACE_LATTICE_INVITES_TAB",
    Roles = "SPACE_ROLES_TAB",
    // Lattice: its roles with colours
    LatticeRoles = "SPACE_LATTICE_ROLES_TAB",
    // Lattice: what new members are shown when they open the space
    LatticeWelcome = "SPACE_LATTICE_WELCOME_TAB",
    Advanced = "SPACE_ADVANCED_TAB",
}

interface IProps {
    matrixClient: MatrixClient;
    space: Room;
    onFinished(this: void): void;
}

const SpaceSettingsDialog: React.FC<IProps> = ({ matrixClient: cli, space, onFinished }) => {
    useDispatcher(defaultDispatcher, (payload) => {
        if (payload.action === Action.AfterLeaveRoom && payload.room_id === space.roomId) {
            onFinished();
        }
    });

    const tabs = useMemo(() => {
        return [
            new Tab(
                SpaceSettingsTab.General,
                _td("common|general"),
                <SettingsSolidIcon key={SpaceSettingsTab.General} />,
                <SpaceSettingsGeneralTab key={SpaceSettingsTab.General} matrixClient={cli} space={space} />,
            ),
            new Tab(
                SpaceSettingsTab.Visibility,
                _td("room_settings|visibility|title"),
                <VisibilityOnIcon key={SpaceSettingsTab.Visibility} />,
                <SpaceSettingsVisibilityTab
                    key={SpaceSettingsTab.Visibility}
                    matrixClient={cli}
                    space={space}
                    closeSettingsFn={onFinished}
                />,
            ),
            invitesSettingsTab(cli, space, SpaceSettingsTab.LatticeInvites),
            hasRolesTab(cli, space)
                ? new Tab(
                      SpaceSettingsTab.LatticeRoles,
                      _td("intercom|roles|title"),
                      <UserProfileIcon key={SpaceSettingsTab.LatticeRoles} />,
                      <RolesSettingsTab key={SpaceSettingsTab.LatticeRoles} client={cli} room={space} />,
                  )
                : null,
            hasWelcomeTab(cli, space)
                ? new Tab(
                      SpaceSettingsTab.LatticeWelcome,
                      _td("intercom|welcome|settings_title"),
                      <RaisedHandSolidIcon key={SpaceSettingsTab.LatticeWelcome} />,
                      <WelcomeSettingsTab key={SpaceSettingsTab.LatticeWelcome} client={cli} space={space} />,
                  )
                : null,
            new Tab(
                SpaceSettingsTab.Roles,
                _td("room_settings|permissions|title"),
                <AdminIcon key={SpaceSettingsTab.Roles} />,
                <RolesRoomSettingsTab key={SpaceSettingsTab.Roles} room={space} />,
            ),
            SettingsStore.getValue(UIFeature.AdvancedSettings)
                ? new Tab(
                      SpaceSettingsTab.Advanced,
                      _td("common|advanced"),
                      <AdvancedSettingsIcon key={SpaceSettingsTab.Advanced} />,
                      <AdvancedRoomSettingsTab
                          key={SpaceSettingsTab.Advanced}
                          room={space}
                          closeSettingsFn={onFinished}
                      />,
                  )
                : null,
        ].filter(Boolean) as NonEmptyArray<Tab<SpaceSettingsTab>>;
    }, [cli, space, onFinished]);

    const [activeTabId, setActiveTabId] = React.useState(SpaceSettingsTab.General);
    // Lattice: the whole window, the menu down the side under the space's name
    const layer = useSettingsLayer(onFinished);
    const tabHeading = useMemo(() => roomSettingsHeading(space), [space]);

    return (
        <BaseDialog
            title={_t("space_settings|title", { spaceName: space.name || _t("common|unnamed_space") })}
            className={`mx_SpaceSettingsDialog ${layer.className}`}
            contentId="mx_SpaceSettingsDialog"
            onFinished={layer.close}
            fixedWidth={false}
        >
            <div className="mx_SpaceSettingsDialog_content" id="mx_SpaceSettingsDialog">
                <TabbedView
                    tabs={tabs}
                    activeTabId={activeTabId}
                    onChange={setActiveTabId}
                    tabHeading={tabHeading}
                    labelsHiddenBelow={SETTINGS_LAYER_ICONS_ONLY_BELOW}
                />
            </div>
        </BaseDialog>
    );
};

export default SpaceSettingsDialog;
