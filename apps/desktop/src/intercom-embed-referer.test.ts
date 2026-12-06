/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { withYouTubeEmbedReferer, youTubeEmbedReferer } from "./intercom-embed-referer.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLAYER = "https://www.youtube-nocookie.com/embed/aB3_-xY9zQw?autoplay=1&rel=0&playsinline=1";

describe("youTubeEmbedReferer", () => {
    it("names the app by the ID it is built with, over https", () => {
        const build = JSON.parse(readFileSync(path.join(__dirname, "..", "intercom", "build.json"), "utf8"));
        expect(youTubeEmbedReferer()).toBe(`https://${build.appId}/`);
        expect(youTubeEmbedReferer("chat.example.app")).toBe("https://chat.example.app/");
    });
});

describe("withYouTubeEmbedReferer", () => {
    it("adds the app's Referer to the player frame's request, keeping its other headers", () => {
        expect(
            withYouTubeEmbedReferer(
                { url: PLAYER, resourceType: "subFrame", requestHeaders: { "User-Agent": "UA" } },
                "chat.example.app",
            ),
        ).toEqual({ "User-Agent": "UA", "Referer": "https://chat.example.app/" });
    });

    it("also on the player's host without www", () => {
        expect(
            withYouTubeEmbedReferer({
                url: "https://youtube-nocookie.com/embed/aB3_-xY9zQw",
                resourceType: "subFrame",
                requestHeaders: {},
            }),
        ).toEqual({ Referer: youTubeEmbedReferer() });
    });

    it.each(["vector://vector/webapp/", "", "null"])("replaces a Referer that is no web address: %j", (referer) => {
        expect(
            withYouTubeEmbedReferer(
                { url: PLAYER, resourceType: "subFrame", requestHeaders: { referer } },
                "chat.example.app",
            ),
        ).toEqual({ Referer: "https://chat.example.app/" });
    });

    it("keeps a web Referer the request already has", () => {
        expect(
            withYouTubeEmbedReferer({
                url: PLAYER,
                resourceType: "subFrame",
                requestHeaders: { Referer: "https://chat.example.org/" },
            }),
        ).toBeUndefined();
    });

    it.each([
        ["the player's own requests", "https://www.youtube-nocookie.com/s/player/base.js", "script"],
        [
            "a page of the player's host that is not the player",
            "https://www.youtube-nocookie.com/watch?v=x",
            "subFrame",
        ],
        ["the player loaded as a page of its own", PLAYER, "mainFrame"],
        ["youtube.com itself", "https://www.youtube.com/embed/aB3_-xY9zQw", "subFrame"],
        ["a look-alike host", "https://www.youtube-nocookie.com.evil.org/embed/aB3_-xY9zQw", "subFrame"],
        ["plain http", "http://www.youtube-nocookie.com/embed/aB3_-xY9zQw", "subFrame"],
        ["Vimeo's player", "https://player.vimeo.com/video/76979871?autoplay=1&dnt=1", "subFrame"],
        ["the homeserver's media", "https://matrix.example.org/_matrix/client/v1/media/download/x/y", "image"],
        ["no address at all", "not a url", "subFrame"],
    ])("leaves %s alone", (_, url, resourceType) => {
        expect(withYouTubeEmbedReferer({ url, resourceType, requestHeaders: {} })).toBeUndefined();
    });
});
