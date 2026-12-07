/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import { VideoMiniPlayerViewModel } from "./VideoMiniPlayerViewModel";
import { MiniPlayerStore } from "../../intercom/embeds/MiniPlayerStore";
import { MatrixDispatcher } from "../../dispatcher/dispatcher";

const made: MiniPlayerStore[] = [];
const newStore = (): MiniPlayerStore => {
    const store = new MiniPlayerStore(new MatrixDispatcher(), () => null as unknown as MatrixClient);
    made.push(store);
    return store;
};

afterEach(() => {
    for (const store of made.splice(0)) store.dispose();
});

describe("VideoMiniPlayerViewModel", () => {
    it("shows what plays; a video site's player has no play button of the app's", () => {
        const store = newStore();
        const vm = new VideoMiniPlayerViewModel({ store });
        store.play({
            key: "$one https://youtu.be/aB3_-xY9zQw",
            roomId: "!harbour:example.org",
            eventId: "$one",
            title: "A jam jar station",
            providerName: "YouTube",
            src: "https://www.youtube-nocookie.com/embed/aB3_-xY9zQw",
            frame: true,
        });
        expect(vm.getSnapshot()).toEqual({ title: "A jam jar station", providerName: "YouTube", paused: undefined });
        vm.dispose();
    });

    it("has play and pause for the app's own player", () => {
        const store = newStore();
        store.play({
            key: "$two",
            roomId: "!harbour:example.org",
            eventId: "$two",
            title: "harbour-at-dusk.mp4",
            providerName: "",
            src: "blob:video",
            frame: false,
        });
        const vm = new VideoMiniPlayerViewModel({ store });
        expect(vm.getSnapshot().paused).toBe(false);
        store.setPaused(true);
        expect(vm.getSnapshot().paused).toBe(true);
        vm.dispose();
    });

    it("is upright for an upright video, as high as the window tells it can be", () => {
        const store = newStore();
        const vm = new VideoMiniPlayerViewModel({ store });
        const short = {
            key: "$three https://youtube.com/shorts/aB3_-xY9zQw",
            roomId: "!harbour:example.org",
            eventId: "$three",
            title: "Three knots",
            providerName: "YouTube",
            src: "https://www.youtube-nocookie.com/embed/aB3_-xY9zQw",
            frame: true,
            portrait: true,
        };
        store.play(short);
        expect(vm.getSnapshot()).toMatchObject({ portrait: true, screenHeight: undefined });
        vm.setScreenHeight(240);
        expect(vm.getSnapshot()).toMatchObject({ portrait: true, screenHeight: 240 });
        // A wide video after it: the window is wide again
        store.play({ ...short, key: "$four", portrait: undefined });
        expect(vm.getSnapshot().portrait).toBeUndefined();
        expect(vm.getSnapshot().screenHeight).toBeUndefined();
        vm.dispose();
    });

    it("hands its buttons to the store", () => {
        const store = newStore();
        const vm = new VideoMiniPlayerViewModel({ store });
        const spies = {
            togglePaused: vi.spyOn(store, "togglePaused"),
            backToMessage: vi.spyOn(store, "backToMessage"),
            fullScreen: vi.spyOn(store, "fullScreen"),
            close: vi.spyOn(store, "close"),
        };
        vm.onTogglePaused();
        vm.onBackToMessage();
        vm.onFullScreen();
        vm.onClose();
        for (const spy of Object.values(spies)) expect(spy).toHaveBeenCalledTimes(1);
        vm.dispose();
    });
});
