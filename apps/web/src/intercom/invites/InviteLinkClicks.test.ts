/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";

import { openInviteLinkFromClick } from "./InviteLinkClicks";

describe("openInviteLinkFromClick", () => {
    it("opens Join with an invite link for an invite link", () => {
        const open = vi.fn();
        expect(openInviteLinkFromClick("https://matrix.example.org/invite/Ab3dE9xY/?x=1", open)).toBe(true);
        expect(open).toHaveBeenCalledWith("https://matrix.example.org/invite/Ab3dE9xY");
    });

    it("leaves other links to the browser", () => {
        const open = vi.fn();
        for (const href of [
            "https://example.org/",
            "https://discord.com/invite/Ab3dE9xY",
            "https://matrix.to/#/#harbour:example.org",
            "",
            null,
            undefined,
        ]) {
            expect(openInviteLinkFromClick(href, open)).toBe(false);
        }
        expect(open).not.toHaveBeenCalled();
    });
});
