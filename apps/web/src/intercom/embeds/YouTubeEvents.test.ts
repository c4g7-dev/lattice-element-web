/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    commandMessage,
    isPlayerMessage,
    isYouTubePlayer,
    LISTEN_FOR_MS,
    LISTEN_INTERVAL_MS,
    listeningMessage,
    PlayerState,
    readPlayerMessage,
    sendCommand,
    watchPlayer,
} from "./YouTubeEvents";
import { youTubeVideo } from "./VideoLinks";

const PLAYER = "https://www.youtube-nocookie.com";

describe("isYouTubePlayer", () => {
    it("knows YouTube's player from Vimeo's and a file", () => {
        expect(isYouTubePlayer(youTubeVideo("https://youtu.be/aB3_-xY9zQw")!.src)).toBe(true);
        expect(isYouTubePlayer("https://player.vimeo.com/video/76979871?autoplay=1&dnt=1")).toBe(false);
        expect(isYouTubePlayer("https://www.youtube-nocookie.com.evil.org/embed/aB3_-xY9zQw")).toBe(false);
    });
});

describe("the player's messages", () => {
    it("says it is listening as YouTube's iframe API does", () => {
        expect(JSON.parse(listeningMessage(1))).toEqual({ event: "listening", id: 1, channel: "widget" });
    });

    it.each([
        JSON.stringify({ event: "onStateChange", info: 0, id: 1 }),
        JSON.stringify({ event: "infoDelivery", info: { playerState: 0, currentTime: 8.1 }, id: 1 }),
        { event: "onStateChange", info: 0 },
    ])("reads %j as the end", (data) => {
        expect(readPlayerMessage(data)?.state).toBe(PlayerState.Ended);
    });

    it.each([
        JSON.stringify({ event: "onStateChange", info: 1 }),
        JSON.stringify({ event: "onStateChange", info: 2 }),
        JSON.stringify({ event: "infoDelivery", info: { currentTime: 3 } }),
        JSON.stringify({ event: "infoDelivery", info: { playerState: -1 } }),
        JSON.stringify({ event: "onReady", info: null }),
        "not json",
        "0",
        null,
        42,
    ])("does not read %j as the end", (data) => {
        expect(readPlayerMessage(data)?.state).not.toBe(PlayerState.Ended);
    });

    it("tells the player's own messages", () => {
        expect(isPlayerMessage(JSON.stringify({ event: "onReady", info: null }))).toBe(true);
        expect(isPlayerMessage("hello")).toBe(false);
    });

    it("reads the player's state, where it is and how long its video is", () => {
        expect(readPlayerMessage(JSON.stringify({ event: "onStateChange", info: 2 }))).toEqual({ state: 2 });
        expect(
            readPlayerMessage(
                JSON.stringify({
                    event: "initialDelivery",
                    info: { playerState: -1, currentTime: 0, duration: 212.4, videoLoadedFraction: 0 },
                }),
            ),
        ).toEqual({ state: -1, time: 0, duration: 212.4 });
        expect(readPlayerMessage(JSON.stringify({ event: "infoDelivery", info: { currentTime: 3.5 } }))).toEqual({
            time: 3.5,
        });
        // A live stream's length is not known
        expect(readPlayerMessage({ event: "infoDelivery", info: { currentTime: 3, duration: 0 } })).toEqual({
            time: 3,
        });
        expect(readPlayerMessage({ event: "infoDelivery", info: { volume: 100 } })).toBeNull();
        expect(readPlayerMessage({ event: "onStateChange", info: "playing" })).toBeNull();
        expect(readPlayerMessage({ event: "onReady" })).toBeNull();
        expect(readPlayerMessage("not json")).toBeNull();
    });

    it("tells the player what to do as YouTube's iframe API does", () => {
        expect(JSON.parse(commandMessage("pauseVideo"))).toEqual({
            event: "command",
            func: "pauseVideo",
            args: [],
            id: 1,
            channel: "widget",
        });
        const frame = document.createElement("iframe");
        const postMessage = vi.fn();
        Object.defineProperty(frame, "contentWindow", { value: { postMessage } });
        sendCommand(frame, "seekTo", [42, true]);
        expect(postMessage).toHaveBeenCalledWith(commandMessage("seekTo", [42, true]), PLAYER);
    });
});

describe("watchPlayer", () => {
    const player = { postMessage: vi.fn() };
    const other = { postMessage: vi.fn() };
    let frame: HTMLIFrameElement;
    let stop: (() => void) | undefined;
    const onEnded = vi.fn();
    const onReport = vi.fn();
    const watchForEnd = (frame: HTMLIFrameElement, onEnded: () => void): (() => void) =>
        watchPlayer(frame, { onEnded, onReport });

    const message = (data: unknown, origin = PLAYER, source: object = player): void => {
        window.dispatchEvent(new MessageEvent("message", { data, origin, source: source as Window }));
    };

    beforeEach(() => {
        vi.useFakeTimers();
        player.postMessage.mockClear();
        onEnded.mockClear();
        onReport.mockClear();
        frame = document.createElement("iframe");
        Object.defineProperty(frame, "contentWindow", { value: player });
    });

    afterEach(() => {
        stop?.();
        stop = undefined;
        vi.useRealTimers();
    });

    it("says it is listening once the player is loaded, then again until the player answers", () => {
        stop = watchForEnd(frame, onEnded);
        frame.dispatchEvent(new Event("load"));
        expect(player.postMessage).toHaveBeenCalledWith(listeningMessage(1), PLAYER);
        vi.advanceTimersByTime(LISTEN_INTERVAL_MS * 3);
        expect(player.postMessage).toHaveBeenCalledTimes(4);
        message(JSON.stringify({ event: "onReady" }));
        vi.advanceTimersByTime(LISTEN_INTERVAL_MS * 3);
        expect(player.postMessage).toHaveBeenCalledTimes(4);
    });

    it("gives up saying it after a while, for a player that never answers", () => {
        stop = watchForEnd(frame, onEnded);
        vi.advanceTimersByTime(LISTEN_FOR_MS + LISTEN_INTERVAL_MS * 4);
        const said = player.postMessage.mock.calls.length;
        vi.advanceTimersByTime(LISTEN_INTERVAL_MS * 10);
        expect(player.postMessage).toHaveBeenCalledTimes(said);
    });

    it("calls back when the video has ended", () => {
        stop = watchForEnd(frame, onEnded);
        message(JSON.stringify({ event: "infoDelivery", info: { playerState: 1 } }));
        expect(onEnded).not.toHaveBeenCalled();
        message(JSON.stringify({ event: "onStateChange", info: 0 }));
        expect(onEnded).toHaveBeenCalledTimes(1);
    });

    it("tells whether the player plays, and where it is, once it has said its state", () => {
        stop = watchForEnd(frame, onEnded);
        // Where it is, before its state: nothing to tell yet
        message(JSON.stringify({ event: "infoDelivery", info: { currentTime: 0, duration: 212 } }));
        expect(onReport).not.toHaveBeenCalled();
        message(JSON.stringify({ event: "initialDelivery", info: { playerState: -1, currentTime: 0 } }));
        expect(onReport).toHaveBeenLastCalledWith({ playing: false, time: 0, duration: 212 });
        message(JSON.stringify({ event: "onStateChange", info: 3 }));
        expect(onReport).toHaveBeenLastCalledWith({ playing: true, time: 0, duration: 212 });
        message(JSON.stringify({ event: "onStateChange", info: 1 }));
        message(JSON.stringify({ event: "infoDelivery", info: { currentTime: 42.5 } }));
        expect(onReport).toHaveBeenLastCalledWith({ playing: true, time: 42.5, duration: 212 });
        message(JSON.stringify({ event: "onStateChange", info: 2 }));
        expect(onReport).toHaveBeenLastCalledWith({ playing: false, time: 42.5, duration: 212 });
        message(JSON.stringify({ event: "infoDelivery", info: { playerState: 5 } }));
        expect(onReport).toHaveBeenLastCalledWith({ playing: false, time: 42.5, duration: 212 });
    });

    it("hears only its own player, from YouTube's address", () => {
        stop = watchForEnd(frame, onEnded);
        message(JSON.stringify({ event: "onStateChange", info: 0 }), "https://evil.example.org");
        message(JSON.stringify({ event: "onStateChange", info: 0 }), PLAYER, other);
        message(JSON.stringify({ event: "onStateChange", info: 1 }), "https://evil.example.org");
        expect(onEnded).not.toHaveBeenCalled();
        expect(onReport).not.toHaveBeenCalled();
    });

    it("stops listening", () => {
        watchForEnd(frame, onEnded)();
        message(JSON.stringify({ event: "onStateChange", info: 0 }));
        frame.dispatchEvent(new Event("load"));
        vi.advanceTimersByTime(LISTEN_INTERVAL_MS * 4);
        expect(onEnded).not.toHaveBeenCalled();
        expect(player.postMessage).not.toHaveBeenCalled();
    });
});
