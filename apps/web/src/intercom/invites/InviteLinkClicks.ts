/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { isLatticeInviteLink, parseInviteLink } from "./InviteLinks";

/** Opens "Join with an invite link" filled in with a link. */
type OpenJoinDialog = (url: string) => void;

// The dialog is loaded when it is first needed: this module sits under the timeline's links
const openJoinDialog: OpenJoinDialog = (url) => {
    void import("./JoinInviteDialog").then(({ showJoinInviteDialog }) => showJoinInviteDialog(url));
};

/**
 * A click on a link in a message: an invite link (`https://<host>/invite/<code>`) opens "Join with
 * an invite link" rather than the browser.
 * @returns whether it was an invite link, opened in the app (the click is then done with)
 */
export function openInviteLinkFromClick(
    href: string | null | undefined,
    open: OpenJoinDialog = openJoinDialog,
): boolean {
    if (!href || !isLatticeInviteLink(href)) return false;
    open(parseInviteLink(href)!.url);
    return true;
}
