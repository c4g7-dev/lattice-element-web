/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { act, renderHook } from "test-utils-rtl";
import { afterEach, describe, expect, it } from "vitest";

import { clipOutside, scrollParent, scrollToShow, useMiniPlayerWindow } from "./MiniPlayer";
import { MiniPlayerStore, videoKey } from "./MiniPlayerStore";

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
    ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

describe("clipOutside", () => {
    const timeline = rect(0, 100, 800, 500);

    it("cuts nothing of a card wholly in view", () => {
        expect(clipOutside(rect(20, 200, 400, 225), timeline)).toBeNull();
    });

    it("cuts what is above the timeline (under the room's header)", () => {
        expect(clipOutside(rect(20, 40, 400, 225), timeline)).toBe("inset(60px 0px 0px 0px)");
    });

    it("cuts what is below the timeline (under the composer)", () => {
        expect(clipOutside(rect(20, 500, 400, 225), timeline)).toBe("inset(0px 0px 125px 0px)");
    });

    it("cuts at the sides too", () => {
        expect(clipOutside(rect(-10, 200, 820, 100), timeline)).toBe("inset(0px 10px 0px 10px)");
    });
});

describe("scrollToShow", () => {
    const timeline = rect(0, 100, 800, 500);

    it("does not scroll for a card wholly in view", () => {
        expect(scrollToShow(rect(20, 200, 400, 225), timeline, 12)).toBe(0);
    });

    it("scrolls down for a card cut by the timeline's bottom (the message's top in its middle)", () => {
        expect(scrollToShow(rect(20, 400, 400, 225), timeline, 12)).toBe(400 + 225 + 12 - 600);
    });

    it("scrolls up for a card cut by the timeline's top", () => {
        expect(scrollToShow(rect(20, 80, 400, 225), timeline, 12)).toBe(80 - 12 - 100);
    });

    it("shows the top of a card taller than the timeline", () => {
        expect(scrollToShow(rect(20, 300, 400, 600), timeline, 12)).toBe(300 - 12 - 100);
    });
});

describe("scrollParent", () => {
    it("finds the nearest ancestor that scrolls up and down", () => {
        const timeline = document.createElement("div");
        timeline.style.overflowY = "auto";
        const tile = document.createElement("div");
        tile.style.overflowX = "hidden";
        const card = document.createElement("div");
        timeline.append(tile);
        tile.append(card);
        document.body.append(timeline);
        expect(scrollParent(card)).toBe(timeline);
        timeline.remove();
    });

    it("finds none outside a scrolling box", () => {
        const card = document.createElement("div");
        document.body.append(card);
        expect(scrollParent(card)).toBeNull();
        card.remove();
    });
});

describe("useMiniPlayerWindow", () => {
    const store = MiniPlayerStore.instance;

    afterEach(() => {
        act(() => store.close());
    });

    it("has the window only while a video plays out of its card", () => {
        const { result } = renderHook(() => useMiniPlayerWindow());
        expect(result.current).toBeNull();

        const key = videoKey("$one", "https://youtu.be/aB3_-xY9zQw");
        act(() =>
            store.play({
                key,
                roomId: "!harbour:example.org",
                eventId: "$one",
                title: "A jam jar station",
                providerName: "YouTube",
                src: "https://www.youtube-nocookie.com/embed/aB3_-xY9zQw",
                frame: true,
            }),
        );
        // In its card, where it was started
        expect(result.current).toBeNull();

        act(() => store.setAnchor("card", key, 0));
        expect(result.current).toBeInstanceOf(Function);

        act(() => store.setAnchor("card", key, 1));
        expect(result.current).toBeNull();
    });
});
