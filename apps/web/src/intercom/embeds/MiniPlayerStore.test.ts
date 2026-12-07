/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MatrixClient, type Room, RoomEvent, TypedEventEmitter } from "matrix-js-sdk/src/matrix";

import { MatrixDispatcher } from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import {
    FIRST_ANCHOR_TIMEOUT_MS,
    MiniPlayerStore,
    type MiniPlayerVideo,
    REVEAL_MS,
    REVEAL_WAIT_MS,
    videoKey,
} from "./MiniPlayerStore";

const ROOM = "!harbour:example.org";
const OTHER_ROOM = "!deck:example.org";

const video = (eventId: string, link = "https://youtu.be/aB3_-xY9zQw", roomId = ROOM): MiniPlayerVideo => ({
    key: videoKey(eventId, link),
    roomId,
    eventId,
    title: "Building a weather station from a jam jar",
    providerName: "YouTube",
    src: "https://www.youtube-nocookie.com/embed/aB3_-xY9zQw?autoplay=1&rel=0&playsinline=1",
    frame: true,
});

describe("MiniPlayerStore", () => {
    let dispatcher: MatrixDispatcher;
    let client: TypedEventEmitter<
        RoomEvent.MyMembership,
        { [RoomEvent.MyMembership]: (room: Room, membership: string) => void }
    >;
    let store: MiniPlayerStore;

    beforeEach(() => {
        vi.useFakeTimers();
        dispatcher = new MatrixDispatcher();
        client = new TypedEventEmitter();
        store = new MiniPlayerStore(dispatcher, () => client as unknown as MatrixClient);
    });

    afterEach(() => {
        store.dispose();
        vi.useRealTimers();
    });

    it("plays a video in its card, waiting there for the card to say it is in view", () => {
        const listener = vi.fn();
        store.subscribe(listener);
        const first = video("$one");
        store.play(first);
        expect(store.getSnapshot()).toMatchObject({ video: first, place: "card", host: null });
        expect(listener).toHaveBeenCalled();

        store.setAnchor("a1", first.key, 1);
        expect(store.getSnapshot()).toMatchObject({ place: "card", host: "a1" });
        expect(store.isPlaying(first.key)).toBe(true);
    });

    it("goes to the window when the card does not say where it is", () => {
        store.play(video("$one"));
        vi.advanceTimersByTime(FIRST_ANCHOR_TIMEOUT_MS);
        expect(store.getSnapshot()).toMatchObject({ place: "window", host: null });
    });

    it("goes to the window when the card scrolls out of view, and comes back once it is well in view", () => {
        const first = video("$one");
        store.play(first);
        store.setAnchor("a1", first.key, 1);

        store.setAnchor("a1", first.key, 0.5);
        expect(store.getSnapshot().place).toBe("card");
        store.setAnchor("a1", first.key, 0.1);
        expect(store.getSnapshot()).toMatchObject({ place: "window", host: null });

        // Not back for a glimpse of it
        store.setAnchor("a1", first.key, 0.4);
        expect(store.getSnapshot().place).toBe("window");
        store.setAnchor("a1", first.key, 0.8);
        expect(store.getSnapshot()).toMatchObject({ place: "card", host: "a1" });
    });

    it("goes to the window when the card goes away (another chat is opened), and back when it is shown again", () => {
        const first = video("$one");
        store.play(first);
        store.setAnchor("a1", first.key, 1);
        store.removeAnchor("a1");
        expect(store.getSnapshot().place).toBe("window");

        store.setAnchor("a2", first.key, 1);
        expect(store.getSnapshot()).toMatchObject({ place: "card", host: "a2" });
    });

    it("ignores the anchors of other videos", () => {
        const first = video("$one");
        store.play(first);
        store.setAnchor("other", videoKey("$two", "https://vimeo.com/1"), 1);
        vi.advanceTimersByTime(FIRST_ANCHOR_TIMEOUT_MS);
        expect(store.getSnapshot().place).toBe("window");
    });

    it("plays one video at a time: starting another closes the first", () => {
        const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
        const first = { ...video("$one"), frame: false, src: "blob:first", objectUrl: "blob:first" };
        store.play(first);
        store.setAnchor("a1", first.key, 1);
        const second = video("$two");
        store.play(second);
        expect(store.getSnapshot()).toMatchObject({ video: second, place: "card", host: null });
        expect(store.isPlaying(first.key)).toBe(false);
        expect(revoke).toHaveBeenCalledWith("blob:first");
        // The first card's anchor does not take the second video
        store.setAnchor("a1", first.key, 1);
        expect(store.getSnapshot().host).toBeNull();
        revoke.mockRestore();
    });

    it("stops a video that has played to its end, so its card shows its thumbnail again; not another", () => {
        const first = video("$one");
        store.play(first);
        store.setAnchor("a1", first.key, 1);
        store.ended(video("$two").key);
        expect(store.getSnapshot().video).toBe(first);
        store.ended(first.key);
        expect(store.getSnapshot()).toEqual({ video: null, place: "window", host: null, paused: false });
    });

    it("closes", () => {
        store.play(video("$one"));
        store.close();
        expect(store.getSnapshot()).toEqual({ video: null, place: "window", host: null, paused: false });
        // Its timer has nothing left to do
        vi.advanceTimersByTime(FIRST_ANCHOR_TIMEOUT_MS);
        expect(store.getSnapshot().video).toBeNull();
    });

    it("closes when the video's room is left, not another's", () => {
        store.play(video("$one"));
        client.emit(RoomEvent.MyMembership, { roomId: OTHER_ROOM } as Room, "leave");
        expect(store.getSnapshot().video).not.toBeNull();
        client.emit(RoomEvent.MyMembership, { roomId: ROOM } as Room, "leave");
        expect(store.getSnapshot().video).toBeNull();
        // And stops listening to the client
        expect(client.listenerCount(RoomEvent.MyMembership)).toBe(0);
    });

    it("closes when the account is left", () => {
        store.play(video("$one"));
        dispatcher.dispatch({ action: Action.OnLoggedOut }, true);
        expect(store.getSnapshot().video).toBeNull();
    });

    it("goes back to the message: opens its chat and scrolls to it", () => {
        const dispatched = vi.fn();
        dispatcher.register(dispatched);
        store.play(video("$one"));
        store.backToMessage();
        vi.advanceTimersByTime(1);
        expect(dispatched).toHaveBeenCalledWith(
            expect.objectContaining({
                action: Action.ViewRoom,
                room_id: ROOM,
                event_id: "$one",
                highlighted: true,
                scroll_into_view: true,
            }),
        );
    });

    it("after Back to the message, has its card brought wholly into view for a while from the card's first word", () => {
        const first = video("$one");
        store.play(first);
        expect(store.shouldReveal(first.key)).toBe(false);
        store.backToMessage();
        // The chat opens: the card tells where it is after a while
        vi.advanceTimersByTime(REVEAL_WAIT_MS - 100);
        expect(store.shouldReveal(video("$two").key)).toBe(false);
        expect(store.shouldReveal(first.key)).toBe(true);
        vi.advanceTimersByTime(50);
        expect(store.shouldReveal(first.key)).toBe(true);
        // Not after the time it waits for a card at most…
        vi.advanceTimersByTime(100);
        expect(store.shouldReveal(first.key)).toBe(false);

        // …nor once it has been done for a while
        store.backToMessage();
        expect(store.shouldReveal(first.key)).toBe(true);
        vi.advanceTimersByTime(REVEAL_MS + 1);
        expect(store.shouldReveal(first.key)).toBe(false);
    });

    it("stops bringing the card into view when the video stops", () => {
        const first = video("$one");
        store.play(first);
        store.backToMessage();
        store.close();
        expect(store.shouldReveal(first.key)).toBe(false);
    });

    it("plays, pauses and shows full screen the app's own player", () => {
        const media = document.createElement("video");
        const play = vi.spyOn(media, "play").mockResolvedValue(undefined);
        const pause = vi.spyOn(media, "pause").mockImplementation(() => {});
        media.requestFullscreen = vi.fn().mockResolvedValue(undefined);
        store.play({ ...video("$one"), frame: false, src: "https://media.example.org/a.mp4" });
        store.setMedia(media);

        // A video element starts paused
        store.togglePaused();
        expect(play).toHaveBeenCalled();
        Object.defineProperty(media, "paused", { value: false });
        store.togglePaused();
        expect(pause).toHaveBeenCalled();
        store.fullScreen();
        expect(media.requestFullscreen).toHaveBeenCalled();

        store.setPaused(true);
        expect(store.getSnapshot().paused).toBe(true);
    });

    it("shows a card's video full screen from its button: the player made at once, then full screen", () => {
        store.play(video("$one"));
        const first = document.createElement("iframe");
        first.requestFullscreen = vi.fn().mockResolvedValue(undefined);
        store.setMedia(first);

        // Another card's button: its video starts, and its player is shown full screen once it is made
        const short = { ...video("$two", "https://youtube.com/shorts/aB3_-xY9zQw"), portrait: true };
        store.playFullScreen(short);
        expect(store.getSnapshot().video).toBe(short);
        expect(first.requestFullscreen).not.toHaveBeenCalled();
        store.setMedia(null);
        const player = document.createElement("iframe");
        player.requestFullscreen = vi.fn().mockResolvedValue(undefined);
        store.setMedia(player);
        expect(player.requestFullscreen).toHaveBeenCalledTimes(1);
        // Once only: the player put back in the card after full screen is not sent there again
        store.setMedia(player);
        expect(player.requestFullscreen).toHaveBeenCalledTimes(1);

        // The button of the card that plays: the same player, full screen, without starting again
        store.playFullScreen(short);
        expect(store.getSnapshot().video).toBe(short);
        expect(player.requestFullscreen).toHaveBeenCalledTimes(2);
    });

    it("does not show full screen a video stopped before its player was made", () => {
        store.playFullScreen(video("$one"));
        store.play(video("$two"));
        const player = document.createElement("iframe");
        player.requestFullscreen = vi.fn().mockResolvedValue(undefined);
        store.setMedia(player);
        expect(player.requestFullscreen).not.toHaveBeenCalled();
    });

    it("cuts the player to what is in view, and shows all of it again when the video stops", () => {
        const frame = document.createElement("div");
        store.setFrame(frame);
        store.play(video("$one"));
        store.setClip("inset(10px 0px 0px 0px)");
        expect(frame.style.clipPath).toBe("inset(10px 0px 0px 0px)");
        store.close();
        expect(frame.style.clipPath).toBe("");
    });
});
