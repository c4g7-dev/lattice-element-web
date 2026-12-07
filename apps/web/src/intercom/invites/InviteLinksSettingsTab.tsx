/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import { type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { InviteLinksSettingsView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";
import { LinkIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import { _t, _td } from "../../languageHandler";
import Modal from "../../Modal";
import QuestionDialog from "../../components/views/dialogs/QuestionDialog";
import SettingsTab from "../../components/views/settings/tabs/SettingsTab";
import { SettingsSection } from "../../components/views/settings/shared/SettingsSection";
import { Tab } from "../../components/structures/TabbedView";
import { InviteLinksSettingsViewModel } from "../../viewmodels/intercom/InviteLinksSettingsViewModel";
import { hasInviteService } from "./InviteDiscovery";

/**
 * Whether a space's settings have an Invites tab: for people who may invite there, where the
 * user's homeserver has an invite service.
 */
export function hasInvitesTab(client: MatrixClient, space: Room): boolean {
    try {
        return (
            space.getMyMembership() === KnownMembership.Join &&
            space.canInvite(client.getSafeUserId()) &&
            hasInviteService(client)
        );
    } catch (error) {
        // Whatever goes wrong here must not keep the space's settings from opening
        logger.warn(`Lattice invites: could not tell whether ${space.roomId} has an Invites tab`, error);
        return false;
    }
}

/** Asks before removing the helper account. */
async function confirmTurnOff(space: Room): Promise<boolean> {
    const { finished } = Modal.createDialog(QuestionDialog, {
        title: _t("intercom|invites|turn_off_title"),
        description: _t("intercom|invites|turn_off_description", {
            spaceName: space.name || _t("common|unnamed_space"),
        }),
        button: _t("intercom|invites|turn_off_button"),
        danger: true,
    });
    const [confirmed] = await finished;
    return !!confirmed;
}

interface Props {
    client: MatrixClient;
    space: Room;
}

/** Space settings → Invites. */
export function InviteLinksSettingsTab({ client, space }: Readonly<Props>): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(
        () => new InviteLinksSettingsViewModel({ client, space, deps: { confirmTurnOff } }),
    );
    return (
        <SettingsTab>
            <SettingsSection heading={_t("intercom|invites|settings_heading")}>
                <InviteLinksSettingsView vm={vm} />
            </SettingsSection>
        </SettingsTab>
    );
}

/**
 * The Invites tab of a space's settings, or null where the space has none (see hasInvitesTab).
 * @param id - the tab's ID in the dialog
 */
export function invitesSettingsTab<T extends string>(client: MatrixClient, space: Room, id: T): Tab<T> | null {
    if (!hasInvitesTab(client, space)) return null;
    return new Tab(
        id,
        _td("intercom|invites|settings_tab"),
        <LinkIcon key={id} />,
        <InviteLinksSettingsTab key={id} client={client} space={space} />,
    );
}
