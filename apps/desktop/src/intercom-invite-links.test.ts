/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ipcMain } from "electron";

import {
    INVITE_CHANNEL,
    isInviteDeepLink,
    offerInviteDeepLink,
    parseInviteDeepLink,
    registerInviteDeepLinkIpc,
    takeInviteDeepLink,
} from "./intercom-invite-links.js";

vi.mock("electron", () => ({
    ipcMain: { handle: vi.fn() },
}));

const LINK = "https://matrix.example.org/invite/Ab3dE9xY";
const deepLink = (url: string): string => `lattice://invite?url=${encodeURIComponent(url)}`;

describe("lattice:// invite links", () => {
    beforeEach(() => {
        takeInviteDeepLink();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    describe("isInviteDeepLink", () => {
        it("knows the scheme in any case, and nothing else", () => {
            expect(isInviteDeepLink(deepLink(LINK))).toBe(true);
            expect(isInviteDeepLink("LATTICE://invite")).toBe(true);
            expect(isInviteDeepLink("intercom://vector/webapp/")).toBe(false);
            expect(isInviteDeepLink(LINK)).toBe(false);
            expect(isInviteDeepLink(undefined)).toBe(false);
        });
    });

    describe("parseInviteDeepLink", () => {
        it("reads the invite link of the page's Open in Lattice", () => {
            expect(parseInviteDeepLink(deepLink(LINK))).toBe(LINK);
        });

        it("reads it with a trailing slash, a port, and the action as the path", () => {
            expect(parseInviteDeepLink(deepLink(LINK + "/"))).toBe(LINK);
            expect(parseInviteDeepLink(deepLink("https://example.org:8443/invite/Ab3dE9xY"))).toBe(
                "https://example.org:8443/invite/Ab3dE9xY",
            );
            expect(parseInviteDeepLink(`lattice:invite?url=${encodeURIComponent(LINK)}`)).toBe(LINK);
            expect(parseInviteDeepLink(`lattice://invite/?url=${encodeURIComponent(LINK)}`)).toBe(LINK);
        });

        it("drops a query or fragment of the link", () => {
            expect(parseInviteDeepLink(deepLink(LINK + "?ref=chat#top"))).toBe(LINK);
        });

        it.each([
            "lattice://invite",
            "lattice://join?url=" + encodeURIComponent(LINK),
            deepLink("http://matrix.example.org/invite/Ab3dE9xY"),
            deepLink("https://matrix.example.org/invite/Ab3dE9x"),
            deepLink("https://matrix.example.org/invite/Ab3dE9x0"),
            deepLink("https://matrix.example.org/room/Ab3dE9xY"),
            deepLink("https://user:pw@matrix.example.org/invite/Ab3dE9xY"),
            deepLink("javascript:alert(1)"),
            "intercom://invite?url=" + encodeURIComponent(LINK),
            "not a url",
        ])("refuses %s, which is not an invite link", (bad) => {
            expect(parseInviteDeepLink(bad)).toBeUndefined();
        });
    });

    describe("offer and take", () => {
        it("keeps the link, tells the web app and brings the window up", () => {
            const send = vi.fn();
            const show = vi.fn();
            vi.stubGlobal("mainWindow", { webContents: { send }, isMinimized: () => false, show, focus: vi.fn() });

            expect(offerInviteDeepLink(deepLink(LINK))).toBe(true);

            expect(send).toHaveBeenCalledWith(INVITE_CHANNEL);
            expect(show).toHaveBeenCalled();
            expect(takeInviteDeepLink()).toBe(LINK);
            expect(takeInviteDeepLink()).toBeNull();
        });

        it("keeps the link while there is no window", () => {
            vi.stubGlobal("mainWindow", undefined);
            expect(offerInviteDeepLink(deepLink(LINK))).toBe(true);
            expect(takeInviteDeepLink()).toBe(LINK);
        });

        it("keeps only the newest link", () => {
            vi.stubGlobal("mainWindow", undefined);
            offerInviteDeepLink(deepLink(LINK));
            offerInviteDeepLink(deepLink("https://chat.example.net/invite/Zz9yXw8V"));
            expect(takeInviteDeepLink()).toBe("https://chat.example.net/invite/Zz9yXw8V");
        });

        it("ignores a lattice: URL that is not an invite link", () => {
            vi.stubGlobal("mainWindow", undefined);
            expect(offerInviteDeepLink("lattice://settings")).toBe(false);
            expect(takeInviteDeepLink()).toBeNull();
        });

        it("hands the link to the web app over IPC", () => {
            registerInviteDeepLinkIpc();
            const [channel, handler] = vi.mocked(ipcMain.handle).mock.calls.at(-1)!;
            expect(channel).toBe(INVITE_CHANNEL);
            vi.stubGlobal("mainWindow", undefined);
            offerInviteDeepLink(deepLink(LINK));
            expect((handler as () => string | null)()).toBe(LINK);
            expect((handler as () => string | null)()).toBeNull();
        });
    });
});
