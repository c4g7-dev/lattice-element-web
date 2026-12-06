/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import { type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { useCreateAutoDisposedViewModel, WelcomeSettingsView } from "@element-hq/web-shared-components";

import { _t } from "../../languageHandler";
import SettingsTab from "../../components/views/settings/tabs/SettingsTab";
import { SettingsSection } from "../../components/views/settings/shared/SettingsSection";
import { WelcomeSettingsViewModel } from "../../viewmodels/intercom/WelcomeSettingsViewModel";
import { WELCOME_EVENT_TYPE } from "./LatticeWelcome";
import { showWelcomeDialog } from "./WelcomeDialog";
import { renderWelcomeEmojiButton } from "./WelcomeEmojiButton";

/** Whether a space's settings have a Welcome screen tab: only for users who may send `io.lattice.welcome`. */
export function hasWelcomeTab(client: MatrixClient, space: Room): boolean {
    try {
        return space.isSpaceRoom() && space.currentState.maySendStateEvent(WELCOME_EVENT_TYPE, client.getSafeUserId());
    } catch (error) {
        // Whatever goes wrong here must not keep the space's settings from opening
        logger.warn(`Lattice welcome: could not tell whether ${space.roomId} has a Welcome screen tab`, error);
        return false;
    }
}

interface Props {
    client: MatrixClient;
    space: Room;
}

/** Space settings → Welcome screen. */
export function WelcomeSettingsTab({ client, space }: Readonly<Props>): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(
        () =>
            new WelcomeSettingsViewModel({
                client,
                spaceId: space.roomId,
                onPreview: (welcome) => void showWelcomeDialog(client, space, welcome),
            }),
    );
    return (
        <SettingsTab>
            <SettingsSection heading={_t("intercom|welcome|settings_title")}>
                <WelcomeSettingsView vm={vm} renderEmojiPicker={renderWelcomeEmojiButton} />
            </SettingsSection>
        </SettingsTab>
    );
}
