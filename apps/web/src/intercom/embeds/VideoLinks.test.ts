/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { parseStartTime, playableVideo, playerStartingAt, videoFile, vimeoVideo, youTubeVideo } from "./VideoLinks";

const ID = "aB3_-xY9zQw";
const player = (query = ""): string =>
    `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1${query}&rel=0&playsinline=1&enablejsapi=1`;

describe("parseStartTime", () => {
    it.each([
        ["90", 90],
        ["90s", 90],
        ["1m30s", 90],
        ["1m", 60],
        ["2h", 7200],
        ["1h2m3s", 3723],
        ["1h3s", 3603],
    ])("reads %s as %i seconds", (value, seconds) => {
        expect(parseStartTime(value)).toBe(seconds);
    });

    it.each([null, undefined, "", "0", "0s", "abc", "1x", "-5", "1.5", "s", "m30", "1s2m"])(
        "has no start time for %s",
        (value) => {
            expect(parseStartTime(value)).toBeUndefined();
        },
    );
});

describe("youTubeVideo", () => {
    it.each([
        `https://www.youtube.com/watch?v=${ID}`,
        `https://youtube.com/watch?v=${ID}`,
        `https://m.youtube.com/watch?v=${ID}&feature=share`,
        `https://www.youtube.com/watch?feature=share&v=${ID}`,
        `https://www.youtube.com/live/${ID}`,
        `https://www.youtube.com/embed/${ID}`,
        `https://youtu.be/${ID}`,
        `https://youtu.be/${ID}?si=abcdef`,
        `https://youtube-nocookie.com/embed/${ID}`,
        `https://www.youtube-nocookie.com/embed/${ID}`,
        `https://WWW.YouTube.com/watch?v=${ID}`,
    ])("plays %s from youtube-nocookie.com", (link) => {
        expect(youTubeVideo(link)).toEqual({
            provider: "youtube",
            src: player(),
            frame: true,
            providerName: "YouTube",
        });
    });

    it.each([
        `https://www.youtube.com/shorts/${ID}`,
        `https://youtube.com/shorts/${ID}/`,
        `https://m.youtube.com/shorts/${ID}?feature=share`,
    ])("plays the Short %s upright, from youtube-nocookie.com", (link) => {
        expect(youTubeVideo(link)).toEqual({
            provider: "youtube",
            src: player(),
            frame: true,
            providerName: "YouTube",
            portrait: true,
        });
    });

    it.each([`https://www.youtube.com/watch?v=${ID}`, `https://youtu.be/${ID}`, `https://www.youtube.com/live/${ID}`])(
        "plays %s in a wide frame",
        (link) => {
            expect(youTubeVideo(link)?.portrait).toBeUndefined();
        },
    );

    it.each([
        [`https://youtu.be/${ID}?t=90`, 90],
        [`https://www.youtube.com/watch?v=${ID}&t=1m30s`, 90],
        [`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`, 3723],
        [`https://www.youtube.com/embed/${ID}?start=42`, 42],
        [`https://www.youtube.com/watch?v=${ID}&t=90s`, 90],
    ])("starts %s at %i seconds", (link, start) => {
        expect(youTubeVideo(link)?.src).toBe(player(`&start=${start}`));
    });

    it("leaves out a start time it cannot read", () => {
        expect(youTubeVideo(`https://youtu.be/${ID}?t=soon`)?.src).toBe(player());
    });

    it.each([
        // Not YouTube, whatever the name says
        `https://youtube.com.evil.org/watch?v=${ID}`,
        `https://evil.org/watch?v=${ID}`,
        `https://notyoutube.com/watch?v=${ID}`,
        `https://youtu.be.evil.org/${ID}`,
        // Not https, or with a port or credentials
        `http://www.youtube.com/watch?v=${ID}`,
        `http://youtu.be/${ID}`,
        `https://www.youtube.com:8443/watch?v=${ID}`,
        `https://user:pass@www.youtube.com/watch?v=${ID}`,
        // YouTube Music is a plain card
        `https://music.youtube.com/watch?v=${ID}`,
        // Not a video's page, or not a video's ID
        "https://www.youtube.com/",
        "https://www.youtube.com/@someone",
        "https://www.youtube.com/playlist?list=PL0123456789",
        "https://www.youtube.com/watch?v=short",
        `https://www.youtube.com/watch?v=${ID}x`,
        "https://www.youtube.com/watch?v=aB3_-xY9zQ!",
        `https://www.youtube.com/shorts/${ID}/more`,
        `https://www.youtube.com/channel/${ID}`,
        `https://youtu.be/${ID}/more`,
        "https://youtu.be/",
        "not a link",
        "",
    ])("does not play %s", (link) => {
        expect(youTubeVideo(link)).toBeNull();
    });
});

describe("vimeoVideo", () => {
    it.each([
        ["https://vimeo.com/76979871", "https://player.vimeo.com/video/76979871?autoplay=1&dnt=1"],
        ["https://www.vimeo.com/76979871/", "https://player.vimeo.com/video/76979871?autoplay=1&dnt=1"],
        [
            "https://vimeo.com/76979871/8272103f6e",
            "https://player.vimeo.com/video/76979871?autoplay=1&dnt=1&h=8272103f6e",
        ],
        ["https://player.vimeo.com/video/76979871", "https://player.vimeo.com/video/76979871?autoplay=1&dnt=1"],
        [
            "https://player.vimeo.com/video/76979871?h=8272103f6e&badge=0",
            "https://player.vimeo.com/video/76979871?autoplay=1&dnt=1&h=8272103f6e",
        ],
    ])("plays %s", (link, src) => {
        expect(vimeoVideo(link)).toEqual({ provider: "vimeo", src, frame: true, providerName: "Vimeo" });
    });

    it.each([
        "http://vimeo.com/76979871",
        "https://vimeo.com.evil.org/76979871",
        "https://vimeo.com/channels/staffpicks",
        "https://vimeo.com/76979871/8272103f6e/more",
        "https://vimeo.com/",
        "https://player.vimeo.com/video/abc",
        "https://player.vimeo.com/76979871",
    ])("does not play %s", (link) => {
        expect(vimeoVideo(link)).toBeNull();
    });

    it("drops a hash that is not letters and digits", () => {
        expect(vimeoVideo("https://player.vimeo.com/video/76979871?h=a%26b")?.src).toBe(
            "https://player.vimeo.com/video/76979871?autoplay=1&dnt=1",
        );
    });
});

describe("videoFile", () => {
    it.each([
        "https://media.example.org/clips/boat.mp4",
        "https://media.example.org/clips/boat.webm",
        "https://media.example.org/clips/boat.m4v",
        "https://media.example.org/clips/boat.MOV",
        "https://media.example.org/clips/boat.mp4?download=0",
    ])("plays %s in the app's own player", (link) => {
        expect(videoFile(link)).toEqual({
            provider: "file",
            src: new URL(link).href,
            frame: false,
            providerName: "media.example.org",
        });
    });

    it.each([
        "http://media.example.org/clips/boat.mp4",
        "https://media.example.org/clips/boat.mp4.html",
        "https://media.example.org/clips/boat.mkv",
        "https://media.example.org/clips/?file=boat.mp4",
        "https://media.example.org/clips/boat",
    ])("does not play %s", (link) => {
        expect(videoFile(link)).toBeNull();
    });
});

describe("playableVideo", () => {
    it("takes the link first", () => {
        expect(playableVideo(`https://youtu.be/${ID}`, "https://cdn.example.org/a.mp4")?.provider).toBe("youtube");
        expect(playableVideo("https://vimeo.com/76979871")?.provider).toBe("vimeo");
        expect(playableVideo("https://media.example.org/a.webm")?.provider).toBe("file");
    });

    it("plays a page's og:video when it is a video file, named after the page's host", () => {
        expect(playableVideo("https://news.example.org/story", "https://cdn.example.org/story.mp4")).toEqual({
            provider: "file",
            src: "https://cdn.example.org/story.mp4",
            frame: false,
            providerName: "news.example.org",
        });
    });

    it.each([
        ["no og:video", undefined],
        ["an og:video that is a page", "https://news.example.org/player?id=3"],
        ["an og:video over http", "http://cdn.example.org/story.mp4"],
        ["an og:video that is not a string", 42],
    ])("leaves a page with %s a plain card", (_, ogVideo) => {
        expect(playableVideo("https://news.example.org/story", ogVideo)).toBeNull();
    });

    it.each([
        "https://www.twitch.tv/someone",
        "https://www.tiktok.com/@someone/video/7012345678901234567",
        "https://www.instagram.com/reel/Cabcdefghij/",
        "https://x.com/someone/status/1234567890",
    ])("leaves %s a plain card", (link) => {
        expect(playableVideo(link)).toBeNull();
    });
});

describe("playerStartingAt", () => {
    it("starts YouTube's player at the whole second, in place of the link's own start", () => {
        expect(playerStartingAt(player(), 75.9)).toBe(`${player()}&start=75`);
        expect(playerStartingAt(youTubeVideo(`https://youtu.be/${ID}?t=1m`)!.src, 300)).toBe(player("&start=300"));
    });

    it("starts Vimeo's player with its #t=", () => {
        expect(playerStartingAt(vimeoVideo("https://vimeo.com/76979871")!.src, 42.2)).toBe(
            "https://player.vimeo.com/video/76979871?autoplay=1&dnt=1#t=42s",
        );
    });

    it("leaves a player as it is less than a second in, and anything else", () => {
        expect(playerStartingAt(player(), 0.6)).toBe(player());
        expect(playerStartingAt(player(), Number.NaN)).toBe(player());
        expect(playerStartingAt("https://media.example.org/a.mp4", 30)).toBe("https://media.example.org/a.mp4");
        expect(playerStartingAt("not a link", 30)).toBe("not a link");
    });
});
