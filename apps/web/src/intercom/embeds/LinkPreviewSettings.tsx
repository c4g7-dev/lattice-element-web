/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type ChangeEvent, type JSX } from "react";
import { SettingsToggleInput } from "@vector-im/compound-web";
import { logger } from "matrix-js-sdk/src/logger";

import { _t } from "../../languageHandler";
import SettingsStore from "../../settings/SettingsStore";
import { SettingLevel } from "../../settings/SettingLevel";
import { useSettingValue } from "../../hooks/useSettings";
import { SettingsSubsection } from "../../components/views/settings/shared/SettingsSubsection";
import { type BooleanSettingKey } from "../../settings/Settings";
import { POP_OUT_ON_LEAVE_SETTING } from "./MiniPlayerStore";

/**
 * Settings → Preferences → Chat: Lattice's three switches for link previews, the same as on
 * Android, over upstream's settings, and the one of the cards' videos (all kept on this device):
 * - **Link previews**: `urlPreviewsEnabled`, and `urlPreviewsEnabled_e2ee` with it;
 * - **In encrypted chats: only previews made by the sender**: `urlPreviewsEnabled_e2ee_bundled_only`;
 * - **Send previews with my links**: `feature_msc4095_url_preview_bundle`;
 * - **Pop out a playing video when I leave the chat**: `Lattice.popOutVideoOnLeave`, off.
 */

async function save(settings: BooleanSettingKey[], value: boolean): Promise<void> {
    try {
        for (const setting of settings) await SettingsStore.setValue(setting, null, SettingLevel.DEVICE, value);
    } catch (error) {
        logger.warn(`Could not save ${settings.join(", ")}`, error);
    }
}

function canSet(setting: BooleanSettingKey): boolean {
    return SettingsStore.canSetValue(setting, null, SettingLevel.DEVICE);
}

/** Lattice's link preview settings, under Chat. */
export function LinkPreviewSettings(): JSX.Element {
    const previews = useSettingValue("urlPreviewsEnabled");
    const senderOnly = useSettingValue("urlPreviewsEnabled_e2ee_bundled_only");
    const send = useSettingValue("feature_msc4095_url_preview_bundle");
    const popOut = useSettingValue(POP_OUT_ON_LEAVE_SETTING);
    const disabledMessage = SettingsStore.disabledMessage("urlPreviewsEnabled");

    return (
        <SettingsSubsection heading={_t("intercom|embeds|settings|heading")} formWrap>
            <SettingsToggleInput
                name="lattice_link_previews"
                label={_t("intercom|embeds|settings|link_previews")}
                helpMessage={_t("intercom|embeds|settings|link_previews_description")}
                checked={previews}
                disabled={!canSet("urlPreviewsEnabled")}
                disabledMessage={disabledMessage}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    void save(["urlPreviewsEnabled", "urlPreviewsEnabled_e2ee"], event.target.checked)
                }
            />
            <SettingsToggleInput
                name="lattice_link_previews_sender_only"
                label={_t("intercom|embeds|settings|sender_only")}
                helpMessage={_t("intercom|embeds|settings|sender_only_description")}
                checked={senderOnly}
                disabled={!previews || !canSet("urlPreviewsEnabled_e2ee_bundled_only")}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    void save(["urlPreviewsEnabled_e2ee_bundled_only"], event.target.checked)
                }
            />
            <SettingsToggleInput
                name="lattice_link_previews_send"
                label={_t("intercom|embeds|settings|send")}
                helpMessage={_t("intercom|embeds|settings|send_description")}
                checked={send}
                // The previews sent are those the composer shows while typing, which needs previews on
                disabled={!previews || !canSet("feature_msc4095_url_preview_bundle")}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    void save(["feature_msc4095_url_preview_bundle"], event.target.checked)
                }
            />
            <SettingsToggleInput
                name="lattice_pop_out_video_on_leave"
                label={_t("intercom|embeds|settings|pop_out_on_leave")}
                helpMessage={_t("intercom|embeds|settings|pop_out_on_leave_description")}
                checked={popOut}
                disabled={!canSet(POP_OUT_ON_LEAVE_SETTING)}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    void save([POP_OUT_ON_LEAVE_SETTING], event.target.checked)
                }
            />
        </SettingsSubsection>
    );
}
