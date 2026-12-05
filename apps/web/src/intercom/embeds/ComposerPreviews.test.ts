/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { composerLooksUpPreviews } from "./ComposerPreviews";

describe("composerLooksUpPreviews", () => {
    it("looks up nothing while previews are off in the chat", () => {
        expect(composerLooksUpPreviews(false, false, true, true)).toBe(false);
        expect(composerLooksUpPreviews(false, true, true, false)).toBe(false);
    });

    it("looks up the preview that is sent with the link, in every chat", () => {
        expect(composerLooksUpPreviews(true, true, true, true)).toBe(true);
        expect(composerLooksUpPreviews(true, false, true, true)).toBe(true);
    });

    it("looks up in a chat that is not encrypted, as upstream does", () => {
        expect(composerLooksUpPreviews(true, false, false, true)).toBe(true);
        expect(composerLooksUpPreviews(true, null, false, true)).toBe(true);
    });

    it("does not send a link of an encrypted chat to the homeserver for a preview that stays here", () => {
        expect(composerLooksUpPreviews(true, true, false, true)).toBe(false);
    });

    it("looks up in an encrypted chat whose previews the homeserver may make anyway", () => {
        expect(composerLooksUpPreviews(true, true, false, false)).toBe(true);
    });
});
