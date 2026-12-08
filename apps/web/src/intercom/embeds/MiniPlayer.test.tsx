/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { act, fireEvent, render, renderHook, screen } from "test-utils-rtl";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
    clipOutside,
    MIN_UPRIGHT_SCREEN_HEIGHT,
    PlayingVideo,
    scrollParent,
    scrollToShow,
    timelineOverlays,
    uprightScreenHeight,
    useMiniPlayerWindow,
    visibleArea,
} from "./MiniPlayer";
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

describe("visibleArea", () => {
    const timeline = rect(0, 100, 800, 500);
    const card = rect(20, 300, 430, 242);
    const edges = (area: DOMRect): number[] => [area.left, area.top, area.right, area.bottom];

    it("is the timeline when nothing is drawn over it", () => {
        expect(edges(visibleArea(timeline, [], card))).toEqual([0, 100, 800, 600]);
    });

    it("ends above the bar to jump to the newest messages, across the timeline at its bottom", () => {
        expect(edges(visibleArea(timeline, [rect(16, 554, 768, 38)], card))).toEqual([0, 100, 800, 554]);
    });

    it("starts below the bar to jump to the first unread message, at its top", () => {
        expect(edges(visibleArea(timeline, [rect(16, 100, 768, 34)], card))).toEqual([0, 134, 800, 600]);
    });

    it("ignores what is beside the card, empty or outside the timeline", () => {
        const arrowAtTheEdge = rect(740, 550, 40, 40);
        const noSuggestions = rect(0, 600, 800, 0);
        const belowTheTimeline = rect(0, 610, 800, 40);
        expect(edges(visibleArea(timeline, [arrowAtTheEdge, noSuggestions, belowTheTimeline], card))).toEqual([
            0, 100, 800, 600,
        ]);
    });

    it("cuts the card's video under the bar", () => {
        const area = visibleArea(timeline, [rect(16, 554, 768, 38)], rect(20, 400, 430, 242));
        expect(clipOutside(rect(20, 400, 430, 242), area)).toBe("inset(0px 0px 88px 0px)");
    });
});

describe("timelineOverlays", () => {
    const element = (className: string, box?: DOMRect, attributes: Record<string, string> = {}): HTMLElement => {
        const el = document.createElement("div");
        el.className = className;
        for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
        if (box) el.getBoundingClientRect = () => box;
        return el;
    };

    it("reads the bars over the timeline and the composer's suggestions, not the live regions, as they come and go", () => {
        const room = element("mx_RoomView");
        const scroller = element("mx_RoomView_messagePanel");
        const jumpDock = element("mx_IntercomJumpToPresent");
        const unreadDock = element("mx_IntercomUnreadSince");
        jumpDock.append(element("", rect(0, 0, 1, 1), { "aria-live": "polite" }), element("", rect(16, 554, 768, 38)));
        unreadDock.append(element("", rect(0, 0, 1, 1), { "aria-live": "polite" }));
        room.append(scroller, jumpDock, unreadDock);
        document.body.append(room);

        const overlays = timelineOverlays(scroller);
        expect(overlays().map((box) => box.top)).toEqual([554]);

        unreadDock.append(element("", rect(16, 100, 768, 34)));
        room.append(element("mx_Autocomplete", rect(0, 400, 800, 200)));
        expect(overlays().map((box) => box.top)).toEqual([554, 100, 400]);

        jumpDock.lastElementChild!.remove();
        expect(overlays().map((box) => box.top)).toEqual([100, 400]);
        room.remove();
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

    it("has the window only while a video plays in it: popped out, not scrolled out of view", () => {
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
        // In its card, where it was started, also out of view
        expect(result.current).toBeNull();
        act(() => store.setAnchor("card", key, 0));
        expect(result.current).toBeNull();

        act(() => store.popOut(store.getSnapshot().video!));
        expect(result.current).toBeInstanceOf(Function);

        act(() => store.bringBack());
        expect(result.current).toBeNull();
        act(() => store.removeAnchor("card"));
    });
});

describe("uprightScreenHeight", () => {
    // The frame keeps 80 px from the window's top and 87 px from its bottom; the bar and the borders are 38 px
    const chrome = 38;

    it("is the full height (the landscape window turned upright) in a window tall enough", () => {
        expect(uprightScreenHeight(900, 0, chrome)).toBeUndefined();
        expect(uprightScreenHeight(80 + 87 + chrome + 320, 0, chrome)).toBeUndefined();
    });

    it("is less in a short window, so that the window stays inside it", () => {
        expect(uprightScreenHeight(500, 0, chrome)).toBe(500 - 80 - 87 - chrome);
    });

    it("is less under the call's floating window", () => {
        // The call's window, 278 px, and the gap of 8 px over the mini player
        expect(uprightScreenHeight(900, 286, chrome)).toBeUndefined();
        expect(uprightScreenHeight(700, 286, chrome)).toBe(700 - 80 - 87 - 286 - chrome);
    });

    it("has a least height, however short the window", () => {
        expect(uprightScreenHeight(300, 286, chrome)).toBe(MIN_UPRIGHT_SCREEN_HEIGHT);
    });
});

describe("the player of a video site", () => {
    const store = MiniPlayerStore.instance;

    afterEach(() => {
        act(() => store.close());
    });

    // The test's page loads no frame: what is checked is the element the app makes
    it.each([
        ["a video", false],
        ["a Short", true],
    ])("may go full screen, for %s: the site's own button and the app's", (_, portrait) => {
        const src = "about:blank";
        const key = videoKey("$one", `https://youtube.com/${portrait ? "shorts/" : "watch?v="}aB3_-xY9zQw`);
        act(() =>
            store.play({
                key,
                roomId: "!harbour:example.org",
                eventId: "$one",
                title: "A jam jar station",
                providerName: "YouTube",
                src,
                frame: true,
                portrait,
            }),
        );
        const { container } = render(<PlayingVideo />);
        const frame = container.querySelector("iframe.mx_IntercomVideo_media")!;
        expect(frame).toBeTruthy();
        // Full screen is allowed by both the attribute and the permissions policy, and the sandbox has
        // no say in it: inside the frame, document.fullscreenEnabled is true (checked in Chromium)
        expect(frame.hasAttribute("allowfullscreen")).toBe(true);
        expect(frame.getAttribute("allow")?.split(/;\s*/)).toContain("fullscreen");
        expect(frame.getAttribute("sandbox")?.split(" ")).toEqual(
            expect.arrayContaining(["allow-scripts", "allow-same-origin", "allow-presentation"]),
        );
    });
});

describe("the app's own player", () => {
    const store = MiniPlayerStore.instance;
    const key = videoKey("$clip");
    const clip = {
        key,
        roomId: "!harbour:example.org",
        eventId: "$clip",
        title: "harbour.mp4",
        providerName: "",
        src: "https://media.example.org/harbour.mp4",
        frame: false,
    };

    afterEach(() => {
        act(() => store.close());
        vi.restoreAllMocks();
    });

    it("says whether it plays and where it is, as its video element does", () => {
        const report = vi.spyOn(store, "report");
        act(() => store.play(clip));
        const { container } = render(<PlayingVideo />);
        const media = container.querySelector("video")!;
        Object.defineProperty(media, "currentTime", { value: 12.5, configurable: true });
        Object.defineProperty(media, "duration", { value: 60, configurable: true });
        Object.defineProperty(media, "paused", { value: false, configurable: true });
        fireEvent.play(media);
        expect(report).toHaveBeenLastCalledWith(key, { playing: true, time: 12.5, duration: 60 });
        expect(store.getSnapshot().paused).toBe(false);
        Object.defineProperty(media, "paused", { value: true, configurable: true });
        Object.defineProperty(media, "duration", { value: Number.NaN, configurable: true });
        fireEvent.pause(media);
        expect(report).toHaveBeenLastCalledWith(key, { playing: false, time: 12.5, duration: undefined });
        fireEvent.timeUpdate(media);
        expect(report).toHaveBeenCalledTimes(3);
    });

    it("has a pop-out button over an uploaded video while it plays in its box, not in the window", () => {
        act(() => store.play({ ...clip, uploaded: true }));
        render(<PlayingVideo />);
        act(() => screen.getByRole("button", { name: "Pop out" }).click());
        expect(store.getSnapshot().place).toBe("window");
        expect(screen.queryByRole("button", { name: "Pop out" })).toBeNull();
    });

    it("has none over a linked video file: its card has one in its corner", () => {
        act(() => store.play(clip));
        render(<PlayingVideo />);
        expect(screen.queryByRole("button", { name: "Pop out" })).toBeNull();
    });
});
