/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";
import { type Room } from "matrix-js-sdk/src/matrix";

import {
    addressLinkOf,
    DEFAULT_LINK_SETTINGS,
    isActive,
    isLatticeInviteLink,
    loadLinkSettings,
    localpartFromName,
    parseInviteLink,
    parseInvitesBaseUrl,
    pickReusableLink,
    remainingTime,
    saveLinkSettings,
    settingsOfLink,
} from "./InviteLinks";
import { type InviteLinkObject } from "./InviteService";

const ME = "@ada:example.org";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = 1_765_000_000_000;

function link(overrides: Partial<InviteLinkObject> = {}): InviteLinkObject {
    return {
        code: "Ab3dE9xY",
        url: "https://matrix.example.org/invite/Ab3dE9xY",
        space_id: "!space:example.org",
        created_by: ME,
        created_at: NOW - HOUR,
        expires_at: NOW - HOUR + 7 * DAY,
        max_uses: null,
        uses: 0,
        ...overrides,
    };
}

describe("parseInvitesBaseUrl", () => {
    it("reads the base URL Lattice Server publishes, without a trailing slash", () => {
        const wellKnown = {
            "m.homeserver": { base_url: "https://matrix.example.org" },
            "io.lattice.invites": { base_url: "https://matrix.example.org/_lattice/invites/" },
        };
        expect(parseInvitesBaseUrl(wellKnown)).toBe("https://matrix.example.org/_lattice/invites");
    });

    it("finds nothing where the key is missing or wrong", () => {
        expect(parseInvitesBaseUrl(undefined)).toBeUndefined();
        expect(parseInvitesBaseUrl({})).toBeUndefined();
        expect(parseInvitesBaseUrl({ "io.lattice.invites": "https://x.example.org" })).toBeUndefined();
        expect(parseInvitesBaseUrl({ "io.lattice.invites": { base_url: 5 } })).toBeUndefined();
        expect(parseInvitesBaseUrl({ "io.lattice.invites": { base_url: "not a url" } })).toBeUndefined();
    });

    it("takes https, and http only on this computer", () => {
        expect(parseInvitesBaseUrl({ "io.lattice.invites": { base_url: "http://matrix.example.org/x" } })).toBe(
            undefined,
        );
        expect(
            parseInvitesBaseUrl({ "io.lattice.invites": { base_url: "http://localhost:8080/_lattice/invites" } }),
        ).toBe("http://localhost:8080/_lattice/invites");
    });
});

describe("parseInviteLink", () => {
    it("reads a link, and where its service is", () => {
        expect(parseInviteLink("https://matrix.example.org/invite/Ab3dE9xY")).toEqual({
            url: "https://matrix.example.org/invite/Ab3dE9xY",
            code: "Ab3dE9xY",
            baseUrl: "https://matrix.example.org/_lattice/invites",
        });
    });

    it.each([
        "  https://matrix.example.org/invite/Ab3dE9xY  ",
        "matrix.example.org/invite/Ab3dE9xY",
        "https://matrix.example.org/invite/Ab3dE9xY/",
        "https://matrix.example.org/invite/Ab3dE9xY?via=chat#x",
    ])("takes it with spaces, without the scheme, with a slash, a query or a fragment: %s", (text) => {
        expect(parseInviteLink(text)?.url).toBe("https://matrix.example.org/invite/Ab3dE9xY");
    });

    it("takes a port", () => {
        expect(parseInviteLink("https://example.org:8443/invite/Ab3dE9xY")?.baseUrl).toBe(
            "https://example.org:8443/_lattice/invites",
        );
    });

    it.each([
        "",
        "Ab3dE9xY",
        "harbour/invite/Ab3dE9xY",
        "https://matrix.example.org/invite/",
        "https://matrix.example.org/invite/Ab3dE9x",
        "https://matrix.example.org/invite/Ab3dE9xYZ",
        "https://matrix.example.org/invite/Ab3dE9x0",
        "https://matrix.example.org/invite/Ab3dE9xY/more",
        "https://matrix.example.org/i/Ab3dE9xY",
        "http://matrix.example.org/invite/Ab3dE9xY",
        "ftp://matrix.example.org/invite/Ab3dE9xY",
        "https://user:pw@matrix.example.org/invite/Ab3dE9xY",
        "https://matrix.to/#/#harbour:example.org",
    ])("refuses the bare code, other paths, wrong codes and other schemes: %s", (text) => {
        expect(parseInviteLink(text)).toBeUndefined();
    });
});

describe("isLatticeInviteLink", () => {
    it("is true for an invite link with its scheme", () => {
        expect(isLatticeInviteLink("https://matrix.example.org/invite/Ab3dE9xY")).toBe(true);
    });

    it("leaves other services' invite links and scheme-less text alone", () => {
        expect(isLatticeInviteLink("https://discord.com/invite/Ab3dE9xY")).toBe(false);
        expect(isLatticeInviteLink("https://www.discord.gg/invite/Ab3dE9xY")).toBe(false);
        expect(isLatticeInviteLink("matrix.example.org/invite/Ab3dE9xY")).toBe(false);
        expect(isLatticeInviteLink("https://example.org/blog")).toBe(false);
    });
});

describe("pickReusableLink", () => {
    const settings = DEFAULT_LINK_SETTINGS;

    it("takes the newest active link of the user with the same settings", () => {
        const newer = link({ code: "Newer2aa" });
        const older = link({ code: "Older2aa", created_at: NOW - 2 * HOUR, expires_at: NOW - 2 * HOUR + 7 * DAY });
        expect(pickReusableLink([newer, older], ME, settings, NOW)).toBe(newer);
    });

    it("passes over others' links, other settings and links with less than half their time left", () => {
        const links = [
            link({ code: "Others2a", created_by: "@grace:example.org" }),
            link({ code: "Limited2", max_uses: 10 }),
            link({ code: "Shorter2", expires_at: NOW - HOUR + DAY }),
            link({ code: "Used3aaa", max_uses: null, uses: 3, expires_at: NOW - HOUR + 7 * DAY }),
            link({ code: "Spent2aa", created_at: NOW - 4 * DAY, expires_at: NOW + 3 * DAY }),
        ];
        expect(pickReusableLink(links, ME, settings, NOW)?.code).toBe("Used3aaa");
        expect(pickReusableLink(links.slice(0, 3).concat(links[4]), ME, settings, NOW)).toBeUndefined();
    });

    it("finds a link that never expires and has a limit", () => {
        const forever = link({ expires_at: null, max_uses: 5, uses: 4 });
        expect(pickReusableLink([forever], ME, { expiresInS: null, maxUses: 5 }, NOW)).toBe(forever);
        expect(pickReusableLink([{ ...forever, uses: 5 }], ME, { expiresInS: null, maxUses: 5 }, NOW)).toBeUndefined();
    });
});

describe("settingsOfLink and isActive", () => {
    it("reads the settings back from a link", () => {
        expect(settingsOfLink(link())).toEqual({ expiresInS: 604800, maxUses: null });
        expect(settingsOfLink(link({ expires_at: null, max_uses: 25 }))).toEqual({ expiresInS: null, maxUses: 25 });
    });

    it("knows an expired or used up link", () => {
        expect(isActive(link(), NOW)).toBe(true);
        expect(isActive(link({ expires_at: NOW }), NOW)).toBe(false);
        expect(isActive(link({ max_uses: 1, uses: 1 }), NOW)).toBe(false);
    });
});

describe("remainingTime", () => {
    it("is null for a link that never expires", () => {
        expect(remainingTime(null, NOW)).toBeNull();
    });

    it("says days, hours or minutes", () => {
        expect(remainingTime(NOW + 7 * DAY, NOW)).toEqual({ unit: "days", count: 7 });
        expect(remainingTime(NOW + DAY, NOW)).toEqual({ unit: "days", count: 1 });
        expect(remainingTime(NOW + 23 * HOUR + 40 * 60_000, NOW)).toEqual({ unit: "days", count: 1 });
        expect(remainingTime(NOW + 23 * HOUR, NOW)).toEqual({ unit: "hours", count: 23 });
        expect(remainingTime(NOW + HOUR, NOW)).toEqual({ unit: "hours", count: 1 });
        expect(remainingTime(NOW + 30 * 60_000, NOW)).toEqual({ unit: "minutes", count: 30 });
        expect(remainingTime(NOW - 5, NOW)).toEqual({ unit: "minutes", count: 1 });
    });
});

describe("link settings in storage", () => {
    it("starts with 7 days and no limit, and keeps what the user made last", () => {
        const store = new Map<string, string>();
        const storage = {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => store.set(k, v),
        };
        expect(loadLinkSettings(storage)).toEqual({ expiresInS: 604800, maxUses: null });
        saveLinkSettings({ expiresInS: 3600, maxUses: 10 }, storage);
        expect(loadLinkSettings(storage)).toEqual({ expiresInS: 3600, maxUses: 10 });
    });

    it("ignores settings the service would refuse", () => {
        const storage = { getItem: () => JSON.stringify({ expiresInS: 99, maxUses: 10 }) };
        expect(loadLinkSettings(storage)).toEqual(DEFAULT_LINK_SETTINGS);
        expect(loadLinkSettings({ getItem: () => "{nope" })).toEqual(DEFAULT_LINK_SETTINGS);
    });
});

describe("addresses", () => {
    it("makes the matrix.to link of the main address, or of another", () => {
        const room = (canonical: string | null, alt: string[]): Room =>
            ({ getCanonicalAlias: () => canonical, getAltAliases: () => alt }) as unknown as Room;
        expect(addressLinkOf(room("#harbour:example.org", []))).toBe("https://matrix.to/#/#harbour:example.org");
        expect(addressLinkOf(room(null, ["#boats:example.org"]))).toBe("https://matrix.to/#/#boats:example.org");
        expect(addressLinkOf(room(null, []))).toBeUndefined();
    });

    it("makes a localpart from a name", () => {
        expect(localpartFromName("  Harbour Club! ")).toBe("harbour-club");
    });
});
