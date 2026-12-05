/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";

import { startInviteDeepLinks } from "./InviteDeepLinks";

const LINK = "https://matrix.example.org/invite/Ab3dE9xY";

function setup(signedIn = true, taken: (string | null)[] = [LINK]) {
    const api = { take: vi.fn(async () => taken.shift() ?? null) };
    let notify: () => void = () => {};
    let started: () => void = () => {};
    const open = vi.fn();
    let isSignedIn = signedIn;
    const stop = startInviteDeepLinks(
        api,
        (listener) => (notify = listener),
        (callback) => (started = callback),
        () => isSignedIn,
        open,
    );
    return {
        api,
        open,
        stop,
        notify: () => notify(),
        start: () => started(),
        signIn: () => (isSignedIn = true),
    };
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("startInviteDeepLinks", () => {
    it("does nothing without the desktop app", () => {
        expect(startInviteDeepLinks(undefined)).toBeInstanceOf(Function);
    });

    it("takes the link when the desktop app says there is one", async () => {
        const { notify, open } = setup();
        notify();
        await flush();
        expect(open).toHaveBeenCalledWith(LINK);
    });

    it("takes a link the app was started with once the user is signed in", async () => {
        const { notify, start, signIn, api, open } = setup(false);
        notify();
        await flush();
        expect(api.take).not.toHaveBeenCalled();
        signIn();
        start();
        await flush();
        expect(open).toHaveBeenCalledWith(LINK);
    });

    it("opens nothing for no link or a link that is not an invite", async () => {
        const { notify, open } = setup(true, [null, "https://example.org/"]);
        notify();
        notify();
        await flush();
        expect(open).not.toHaveBeenCalled();
    });

    it("stops", async () => {
        const { notify, stop, open, api } = setup();
        stop();
        notify();
        await flush();
        expect(api.take).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
    });
});
