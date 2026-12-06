/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { useSettingValue } from "../../hooks/useSettings";

/**
 * Whether the composer looks up the preview of a link being typed, which asks one's homeserver
 * for it. Upstream does whenever previews show in the chat. Lattice shows them in encrypted chats
 * by default (only the ones senders made), so it holds back there when the preview would not be
 * sent either: then the link would reach the homeserver for nothing.
 */
export function composerLooksUpPreviews(
    showUrlPreview: boolean,
    isRoomEncrypted: boolean | null | undefined,
    sendPreviews: boolean,
    senderOnlyInEncrypted: boolean,
): boolean {
    if (!showUrlPreview) return false;
    return sendPreviews || !isRoomEncrypted || !senderOnlyInEncrypted;
}

/** {@link composerLooksUpPreviews} with this device's settings. */
export function useComposerLooksUpPreviews(
    showUrlPreview: boolean,
    isRoomEncrypted: boolean | null | undefined,
): boolean {
    const sendPreviews = useSettingValue("feature_msc4095_url_preview_bundle");
    const senderOnly = useSettingValue("urlPreviewsEnabled_e2ee_bundled_only");
    return composerLooksUpPreviews(showUrlPreview, isRoomEncrypted, sendPreviews, senderOnly);
}
