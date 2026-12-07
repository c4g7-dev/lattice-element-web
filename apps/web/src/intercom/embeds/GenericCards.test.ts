/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { hostBrand, isGenericCard, isGenericTitle, normaliseName, repeatsTitle } from "./GenericCards";

describe("hostBrand", () => {
    it.each([
        ["vm.tiktok.com", "tiktok"],
        ["www.tiktok.com", "tiktok"],
        ["instagram.com", "instagram"],
        ["www.bbc.co.uk", "bbc"],
        ["news.example.org", "example"],
        ["x.com", "x"],
        ["localhost", "localhost"],
    ])("names %s %s", (host, brand) => {
        expect(hostBrand(host)).toBe(brand);
    });
});

describe("normaliseName", () => {
    it("reads names alike whatever their case, spaces and signs", () => {
        expect(normaliseName("Tik-Tok ")).toBe("tiktok");
        expect(normaliseName("X (formerly Twitter)")).toBe("xformerlytwitter");
        expect(normaliseName("Café")).toBe("cafe");
    });
});

describe("isGenericTitle", () => {
    it.each([
        // What TikTok gives a robot for every link, short or not
        ["TikTok - Make Your Day", "https://vm.tiktok.com/ZTabc1234/", "vm.tiktok.com"],
        ["TikTok - Make Your Day", "https://www.tiktok.com/@harbourclips/video/7300000000000000001", "www.tiktok.com"],
        // Instagram behind its login
        ["Instagram", "https://www.instagram.com/reel/Cabc123xyz/", "www.instagram.com"],
        ["Log in • Instagram", "https://www.instagram.com/p/Cabc123xyz/", "Instagram"],
        ["Facebook - log in or sign up", "https://www.facebook.com/some.page", "www.facebook.com"],
        ["LinkedIn: Log In or Sign Up", "https://www.linkedin.com/posts/123", "www.linkedin.com"],
        ["X", "https://x.com/someone", "X"],
        ["news.example.org", "https://news.example.org/a", "news.example.org"],
        ["https://example.org/a", "https://example.org/a", "example.org"],
        ["", "https://example.org/a", "example.org"],
        ["Harbour News", "https://news.example.org/a", "Harbour News"],
    ])("finds %j generic for %s", (title, link, siteName) => {
        expect(isGenericTitle(title, link, siteName)).toBe(true);
    });

    it.each([
        ["The harbour's new lights go on this weekend", "https://news.example.org/a", "Harbour News"],
        // A page's own title beside the site's name is longer than a slogan
        [
            "The harbour's new lights go on at last this weekend - Harbour News",
            "https://news.example.org/a",
            "Harbour News",
        ],
        ["Weather station", "https://wiki.example.org/Weather_station", "wiki.example.org"],
        // The site's name inside a longer title is not the title
        ["TikTok creators meet in the harbour", "https://news.example.org/tiktok", "Harbour News"],
        ["Example Domain", "https://example.org/", "example.org"],
    ])("finds %j a real title for %s", (title, link, siteName) => {
        expect(isGenericTitle(title, link, siteName)).toBe(false);
    });
});

describe("isGenericCard", () => {
    const tiktok = {
        link: "https://vm.tiktok.com/ZTabc1234/",
        siteName: "vm.tiktok.com",
        title: "TikTok - Make Your Day",
    };

    it("finds a card with only the site's name or slogan generic", () => {
        expect(isGenericCard(tiktok)).toBe(true);
    });

    it("finds a card with only the site's name and its logo generic", () => {
        expect(
            isGenericCard({
                link: "https://www.instagram.com/reel/Cabc123xyz/",
                siteName: "www.instagram.com",
                title: "Instagram",
                image: { layout: "small" },
            }),
        ).toBe(true);
    });

    it("keeps a card with a description, a large picture or a video", () => {
        expect(isGenericCard({ ...tiktok, description: "A clip of the harbour at dusk" })).toBe(false);
        expect(isGenericCard({ ...tiktok, image: { layout: "large" } })).toBe(false);
        expect(isGenericCard({ ...tiktok, video: { provider: "file" } })).toBe(false);
    });

    it("keeps a card with a real title", () => {
        expect(
            isGenericCard({
                link: "https://example.org/notes",
                siteName: "example.org",
                title: "Notes from the meeting",
            }),
        ).toBe(false);
    });
});

describe("repeatsTitle", () => {
    it("tells a site's name that only repeats the title", () => {
        expect(repeatsTitle("Instagram", "instagram")).toBe(true);
        expect(repeatsTitle("photos.example.org", "photos.example.org")).toBe(true);
        expect(repeatsTitle("Harbour News", "The harbour's new lights")).toBe(false);
        expect(repeatsTitle("", "")).toBe(false);
    });
});
