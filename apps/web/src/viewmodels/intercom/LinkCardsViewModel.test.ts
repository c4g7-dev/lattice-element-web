/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MatrixClient, MatrixEvent } from "matrix-js-sdk/src/matrix";

import type { UrlPreview } from "shared-types";
import { LinkCardsViewModel, type LinkPreviewSource } from "./LinkCardsViewModel";
import { MiniPlayerStore, videoKey } from "../../intercom/embeds/MiniPlayerStore";
import { MatrixDispatcher } from "../../dispatcher/dispatcher";

const YOUTUBE = "https://youtu.be/aB3_-xY9zQw";
const ARTICLE = "https://news.example.org/harbour-lights";

class FakePreviews implements LinkPreviewSource {
    private listeners = new Set<() => void>();
    public previews: UrlPreview[] = [];
    public previewLinks: string[] = [];
    public isPreviewHiddenByUser = false;
    public onHideClick = vi.fn(async () => {
        this.isPreviewHiddenByUser = true;
    });
    public onImageClick = vi.fn();
    public subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };
    public getSnapshot = (): { previews: UrlPreview[] } => ({ previews: this.previews });
    public set(links: string[], previews: UrlPreview[]): void {
        this.previewLinks = links;
        this.previews = previews;
        for (const listener of this.listeners) listener();
    }
}

const article: UrlPreview = {
    link: ARTICLE,
    title: "The harbour's new lights go on this weekend",
    siteName: "Harbour News",
    showTooltipOnLink: false,
    image: {
        imageThumb: "https://matrix.example.org/thumb",
        imageFull: "https://matrix.example.org/full",
        mxcImageFull: "mxc://example.org/full",
        width: 478,
        height: 251,
        playable: false,
    },
};

const event = new MatrixEvent({
    type: "m.room.message",
    content: { msgtype: "m.text", body: `${YOUTUBE} ${ARTICLE}` },
    event_id: "$message",
    room_id: "!harbour:example.org",
    sender: "@nora:example.org",
    origin_server_ts: 0,
});

describe("LinkCardsViewModel", () => {
    let previews: FakePreviews;
    let store: MiniPlayerStore;

    beforeEach(() => {
        previews = new FakePreviews();
        store = new MiniPlayerStore(new MatrixDispatcher(), () => null as unknown as MatrixClient);
    });

    afterEach(() => {
        store.dispose();
    });

    const make = (visible = true, canHide = false): LinkCardsViewModel =>
        new LinkCardsViewModel({ previews, mxEvent: event, visible, canHide, store });

    it("makes cards of the previews, and of video links without one, in the links' order", () => {
        const vm = make();
        expect(vm.getSnapshot().cards).toEqual([]);
        previews.set([YOUTUBE, ARTICLE], [article]);
        const { cards } = vm.getSnapshot();
        expect(cards.map((card) => card.link)).toEqual([YOUTUBE, ARTICLE]);
        expect(cards[0]).toMatchObject({ siteName: "YouTube", video: { providerName: "YouTube", state: "idle" } });
        expect(cards[1]).toMatchObject({ siteName: "Harbour News", image: { layout: "large" } });
        expect(cards[1].video).toBeUndefined();
    });

    it("gives a Short's card an upright frame, and makes no card of a generic page", () => {
        const vm = make();
        const short = "https://youtube.com/shorts/aB3_-xY9zQw";
        const tiktok = "https://vm.tiktok.com/ZTabc1234/";
        previews.set(
            [short, tiktok, YOUTUBE],
            [{ link: tiktok, title: "TikTok - Make Your Day", siteName: "vm.tiktok.com", showTooltipOnLink: false }],
        );
        const { cards } = vm.getSnapshot();
        expect(cards.map((card) => card.link)).toEqual([short, YOUTUBE]);
        expect(cards[0].video).toEqual({ providerName: "YouTube", state: "idle", portrait: true });
        expect(cards[1].video).toEqual({ providerName: "YouTube", state: "idle" });
    });

    it("shows nothing while previews are off, and the cards once they are on", () => {
        const vm = make(false, true);
        previews.set([YOUTUBE], []);
        expect(vm.getSnapshot()).toEqual({ cards: [], canHide: false });
        vm.setVisible(true);
        expect(vm.getSnapshot().cards).toHaveLength(1);
        expect(vm.getSnapshot().canHide).toBe(true);
    });

    it("plays a card's video, says where it plays, and plays one at a time", () => {
        const vm = make();
        previews.set([YOUTUBE, "https://vimeo.com/76979871"], []);
        vm.onPlay(YOUTUBE);
        expect(store.getSnapshot().video).toMatchObject({
            key: videoKey("$message", YOUTUBE),
            roomId: "!harbour:example.org",
            eventId: "$message",
            title: YOUTUBE,
            providerName: "YouTube",
            src: "https://www.youtube-nocookie.com/embed/aB3_-xY9zQw?autoplay=1&rel=0&playsinline=1&enablejsapi=1",
            frame: true,
        });
        expect(vm.getSnapshot().cards.map((card) => card.video?.state)).toEqual(["here", "idle"]);

        store.setAnchor("a1", videoKey("$message", YOUTUBE), 0);
        expect(vm.getSnapshot().cards[0].video?.state).toBe("elsewhere");

        vm.onPlay("https://vimeo.com/76979871");
        expect(vm.getSnapshot().cards.map((card) => card.video?.state)).toEqual(["idle", "here"]);
    });

    it("plays nothing for a card without a video", () => {
        const vm = make();
        previews.set([ARTICLE], [article]);
        vm.onPlay(ARTICLE);
        vm.onFullScreen(ARTICLE);
        expect(store.getSnapshot().video).toBeNull();
    });

    it("plays a Short upright, so that the mini player is upright too", () => {
        const vm = make();
        const short = "https://youtube.com/shorts/aB3_-xY9zQw";
        previews.set([short, YOUTUBE], []);
        vm.onPlay(short);
        expect(store.getSnapshot().video).toMatchObject({ key: videoKey("$message", short), portrait: true });
        vm.onPlay(YOUTUBE);
        expect(store.getSnapshot().video?.portrait).toBeUndefined();
    });

    it("shows a card's video full screen from its button, started first if it does not play", () => {
        const vm = make();
        const short = "https://youtube.com/shorts/aB3_-xY9zQw";
        previews.set([short], []);
        const playFullScreen = vi.spyOn(store, "playFullScreen");
        vm.onFullScreen(short);
        expect(playFullScreen).toHaveBeenCalledWith(
            expect.objectContaining({ key: videoKey("$message", short), portrait: true, frame: true }),
        );
        expect(vm.getSnapshot().cards[0].video?.state).toBe("here");
    });

    it("opens a card's picture with its preview", () => {
        const vm = make();
        previews.set([ARTICLE], [article]);
        vm.onImageClick(ARTICLE);
        expect(previews.onImageClick).toHaveBeenCalledWith(article);
    });

    it("hides the cards of one's own message", async () => {
        const vm = make(true, true);
        previews.set([ARTICLE], [article]);
        vm.onHide();
        await vi.waitFor(() => expect(vm.getSnapshot().cards).toEqual([]));
        expect(previews.onHideClick).toHaveBeenCalled();
    });

    it("stops listening once disposed", () => {
        const vm = make();
        vm.dispose();
        previews.set([ARTICLE], [article]);
        expect(vm.getSnapshot().cards).toEqual([]);
    });
});
