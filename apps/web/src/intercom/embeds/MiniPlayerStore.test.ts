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
    LEAVE_GRACE_MS,
    MAX_RESUME_POINTS,
    MiniPlayerStore,
    POP_OUT_ON_LEAVE_SETTING,
    type MiniPlayerVideo,
    REVEAL_MS,
    REVEAL_WAIT_MS,
    videoKey,
} from "./MiniPlayerStore";
import { commandMessage } from "./YouTubeEvents";
import SettingsStore from "../../settings/SettingsStore";
import { SettingLevel } from "../../settings/SettingLevel";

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
    let popOutOnLeave: boolean;

    beforeEach(() => {
        vi.useFakeTimers();
        dispatcher = new MatrixDispatcher();
        client = new TypedEventEmitter();
        popOutOnLeave = false;
        store = new MiniPlayerStore(
            dispatcher,
            () => client as unknown as MatrixClient,
            () => popOutOnLeave,
        );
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

    it("stops a video whose card never says where it is, its player having said nothing either", () => {
        store.play(video("$one"));
        vi.advanceTimersByTime(FIRST_ANCHOR_TIMEOUT_MS);
        expect(store.getSnapshot().video).toBeNull();
    });

    it("stays in its card while the card scrolls out of view: it does not pop out by itself", () => {
        const first = video("$one");
        store.play(first);
        store.setAnchor("a1", first.key, 1);
        store.report(first.key, { playing: true, time: 12 });
        store.setAnchor("a1", first.key, 0);
        vi.advanceTimersByTime(LEAVE_GRACE_MS * 10);
        expect(store.getSnapshot()).toMatchObject({ video: first, place: "card", host: "a1" });
    });

    it("moves to the same message's card in the thread panel while its own is out of view, and stays there", () => {
        const first = video("$one");
        store.play(first);
        store.setAnchor("timeline", first.key, 1);
        store.setAnchor("thread", first.key, 1);
        expect(store.getSnapshot().host).toBe("timeline");
        store.setAnchor("timeline", first.key, 0.1);
        expect(store.getSnapshot().host).toBe("thread");
        // The thread panel closed: back over the timeline's card, not left
        store.removeAnchor("thread");
        expect(store.getSnapshot().host).toBe("timeline");
    });

    describe("when its chat is left (its card goes away)", () => {
        const youTubePlayer = (): { frame: HTMLIFrameElement; postMessage: ReturnType<typeof vi.fn> } => {
            const frame = document.createElement("iframe");
            const postMessage = vi.fn();
            Object.defineProperty(frame, "contentWindow", { value: { postMessage } });
            return { frame, postMessage };
        };
        const PAUSE = commandMessage("pauseVideo");

        it("pauses a playing video and keeps it, hidden, where it is; its card shows it again at the same moment", () => {
            const first = video("$one");
            const { frame, postMessage } = youTubePlayer();
            store.play(first);
            store.setMedia(frame);
            store.setAnchor("a1", first.key, 1);
            store.report(first.key, { playing: true, time: 42, duration: 300 });

            store.removeAnchor("a1");
            // Not at once: the timeline draws a card anew when it draws its message again
            vi.advanceTimersByTime(LEAVE_GRACE_MS - 1);
            expect(postMessage).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1);
            expect(postMessage).toHaveBeenCalledWith(PAUSE, "https://www.youtube-nocookie.com");
            // No window: it waits in its card, hidden
            expect(store.getSnapshot()).toMatchObject({ video: first, place: "card", host: null });
            store.report(first.key, { playing: false });

            // Back in the chat: the same player over its card, paused where it was
            store.setAnchor("a2", first.key, 1);
            expect(store.getSnapshot()).toMatchObject({ video: first, place: "card", host: "a2" });
            expect(postMessage).toHaveBeenCalledTimes(1);
        });

        it("pauses the app's own player too", () => {
            const media = document.createElement("video");
            const pause = vi.spyOn(media, "pause").mockImplementation(() => {});
            const file = { ...video("$one"), frame: false, src: "https://media.example.org/a.mp4" };
            store.play(file);
            store.setMedia(media);
            store.setAnchor("a1", file.key, 1);
            store.report(file.key, { playing: true, time: 3 });
            store.removeAnchor("a1");
            vi.advanceTimersByTime(LEAVE_GRACE_MS);
            expect(pause).toHaveBeenCalled();
            expect(store.getSnapshot()).toMatchObject({ place: "card", host: null });
        });

        it("does nothing to a paused video, nor to one that has not started", () => {
            const first = video("$one");
            const { frame, postMessage } = youTubePlayer();
            store.play(first);
            store.setMedia(frame);
            store.setAnchor("a1", first.key, 1);
            store.report(first.key, { playing: false, time: 42 });
            store.removeAnchor("a1");
            vi.advanceTimersByTime(LEAVE_GRACE_MS * 10);
            expect(postMessage).not.toHaveBeenCalled();
            expect(store.getSnapshot()).toMatchObject({ video: first, place: "card", host: null });

            store.setAnchor("a2", first.key, 0.5);
            expect(store.getSnapshot().host).toBe("a2");
        });

        it("does nothing when the card is drawn anew at once", () => {
            const first = video("$one");
            const { frame, postMessage } = youTubePlayer();
            store.play(first);
            store.setMedia(frame);
            store.setAnchor("a1", first.key, 1);
            store.report(first.key, { playing: true, time: 42 });
            store.removeAnchor("a1");
            store.setAnchor("a2", first.key, 1);
            vi.advanceTimersByTime(LEAVE_GRACE_MS * 10);
            expect(postMessage).not.toHaveBeenCalled();
            expect(store.getSnapshot()).toMatchObject({ place: "card", host: "a2" });
        });

        it("stops a player that has said nothing of itself (its events blocked): it is never popped out", () => {
            popOutOnLeave = true;
            const first = video("$one");
            store.play(first);
            store.setAnchor("a1", first.key, 1);
            store.removeAnchor("a1");
            vi.advanceTimersByTime(LEAVE_GRACE_MS);
            expect(store.getSnapshot().video).toBeNull();
        });

        it("with the setting, pops a playing video out into the window, where it stays", () => {
            popOutOnLeave = true;
            const first = video("$one");
            const { frame, postMessage } = youTubePlayer();
            store.play(first);
            store.setMedia(frame);
            store.setAnchor("a1", first.key, 1);
            store.report(first.key, { playing: true, time: 42 });
            store.removeAnchor("a1");
            vi.advanceTimersByTime(LEAVE_GRACE_MS);
            expect(store.getSnapshot()).toMatchObject({ video: first, place: "window", host: null });
            expect(postMessage).not.toHaveBeenCalled();

            // Back in the chat: its card says it is in the mini player; it comes back when asked
            store.setAnchor("a2", first.key, 1);
            vi.advanceTimersByTime(LEAVE_GRACE_MS * 10);
            expect(store.getSnapshot()).toMatchObject({ place: "window", host: null });
            store.bringBack();
            expect(store.getSnapshot()).toMatchObject({ place: "card", host: "a2" });
        });

        it("with the setting, leaves a paused video where it is", () => {
            popOutOnLeave = true;
            const first = video("$one");
            store.play(first);
            store.setAnchor("a1", first.key, 1);
            store.report(first.key, { playing: false, time: 42 });
            store.removeAnchor("a1");
            vi.advanceTimersByTime(LEAVE_GRACE_MS * 10);
            expect(store.getSnapshot()).toMatchObject({ video: first, place: "card", host: null });
        });

        it("pauses again a hidden video that started again, as the app's checks go on", () => {
            const first = video("$one");
            const { frame, postMessage } = youTubePlayer();
            store.play(first);
            store.setMedia(frame);
            store.setAnchor("a1", first.key, 1);
            store.report(first.key, { playing: true, time: 42 });
            store.removeAnchor("a1");
            vi.advanceTimersByTime(LEAVE_GRACE_MS);
            store.report(first.key, { playing: false });
            // A key of the keyboard's media keys plays it again while it is hidden; another card says where it is
            store.report(first.key, { playing: true });
            store.setAnchor("other", video("$two").key, 1);
            vi.advanceTimersByTime(LEAVE_GRACE_MS);
            expect(postMessage).toHaveBeenCalledTimes(2);
        });
    });

    it("reads the setting from the app's settings, kept on this device", async () => {
        const own = new MiniPlayerStore(dispatcher, () => client as unknown as MatrixClient);
        const first = video("$one");
        const leave = (): void => {
            own.play(first);
            own.setAnchor("a1", first.key, 1);
            own.report(first.key, { playing: true, time: 42 });
            own.removeAnchor("a1");
            vi.advanceTimersByTime(LEAVE_GRACE_MS);
        };
        try {
            leave();
            expect(own.getSnapshot().place).toBe("card");
            await SettingsStore.setValue(POP_OUT_ON_LEAVE_SETTING, null, SettingLevel.DEVICE, true);
            leave();
            expect(own.getSnapshot().place).toBe("window");
        } finally {
            await SettingsStore.setValue(POP_OUT_ON_LEAVE_SETTING, null, SettingLevel.DEVICE, null);
            own.dispose();
        }
    });

    describe("the pop-out button and Bring back", () => {
        it("moves the video that plays in its card into the window, going on; its card does not take it back", () => {
            const first = video("$one");
            store.play(first);
            store.setAnchor("a1", first.key, 1);
            store.report(first.key, { playing: true, time: 42 });
            store.popOut(first);
            expect(store.getSnapshot()).toMatchObject({ video: first, place: "window", host: null });
            store.setAnchor("a1", first.key, 1);
            vi.advanceTimersByTime(LEAVE_GRACE_MS * 10);
            expect(store.getSnapshot()).toMatchObject({ video: first, place: "window" });

            // The window stays as chats are opened and left
            store.removeAnchor("a1");
            vi.advanceTimersByTime(LEAVE_GRACE_MS * 10);
            expect(store.getSnapshot()).toMatchObject({ video: first, place: "window" });
        });

        it("brings the video back into its card, the same player going on", () => {
            const first = video("$one");
            store.play(first);
            store.setAnchor("a1", first.key, 1);
            store.popOut(first);
            store.bringBack();
            expect(store.getSnapshot()).toMatchObject({ video: first, place: "card", host: "a1" });
        });

        it("starts a video that does not play straight in the window, from where it stopped", () => {
            const first = video("$one");
            store.play(first);
            store.setAnchor("a1", first.key, 1);
            store.report(first.key, { playing: true, time: 75.6, duration: 300 });
            store.close();
            store.popOut(first);
            expect(store.getSnapshot()).toMatchObject({ place: "window", host: null });
            expect(store.getSnapshot().video?.src).toBe(
                "https://www.youtube-nocookie.com/embed/aB3_-xY9zQw?autoplay=1&rel=0&playsinline=1&start=75",
            );
        });
    });

    describe("where a video stopped", () => {
        it("is kept when it is closed (from the window), and it goes on from there when played again", () => {
            const first = video("$one");
            store.play(first);
            store.popOut(first);
            store.report(first.key, { playing: true, time: 61.9, duration: 300 });
            store.close();
            expect(store.getSnapshot().video).toBeNull();
            expect(store.resumePoint(first.key)).toEqual({ time: 61.9, duration: 300 });

            store.play(first);
            expect(store.getSnapshot().video?.src).toContain("&start=61");
            // Once only
            expect(store.resumePoint(first.key)).toBeUndefined();
        });

        it("is kept for the first video when another starts", () => {
            const first = video("$one");
            store.play(first);
            store.report(first.key, { playing: true, time: 20 });
            store.play(video("$two"));
            expect(store.resumePoint(first.key)).toEqual({ time: 20 });
        });

        it("is not kept near the start or the end, nor once the video has ended", () => {
            const first = video("$one");
            store.play(first);
            store.report(first.key, { playing: true, time: 0.4 });
            store.close();
            expect(store.resumePoint(first.key)).toBeUndefined();
            store.play(first);
            store.report(first.key, { playing: true, time: 299, duration: 300 });
            store.close();
            expect(store.resumePoint(first.key)).toBeUndefined();
            store.play(first);
            store.report(first.key, { playing: true, time: 120, duration: 300 });
            store.ended(first.key);
            expect(store.resumePoint(first.key)).toBeUndefined();
        });

        it("goes on for the app's own player from where it was handed over, or else from where it stopped", () => {
            const file = { ...video("$one"), frame: false, src: "https://media.example.org/a.mp4" };
            store.play(file);
            store.report(file.key, { playing: true, time: 33 });
            store.close();
            store.play(file);
            expect(store.getSnapshot().video?.startAt).toBe(33);
            store.report(file.key, { playing: true, time: 40 });
            store.close();
            store.play({ ...file, startAt: 12 });
            expect(store.getSnapshot().video?.startAt).toBe(12);
        });

        it("ignores what another video's player says", () => {
            const first = video("$one");
            store.play(first);
            store.report(video("$two").key, { playing: true, time: 50 });
            store.close();
            expect(store.resumePoint(first.key)).toBeUndefined();
        });

        it("keeps the last ones only", () => {
            for (let index = 0; index <= MAX_RESUME_POINTS; index++) {
                const each = video(`$${index}`);
                store.play(each);
                store.report(each.key, { playing: true, time: 10 });
                store.close();
            }
            expect(store.resumePoint(video("$0").key)).toBeUndefined();
            expect(store.resumePoint(video("$1").key)).toBeDefined();
        });
    });

    it("ignores the anchors of other videos", () => {
        const first = video("$one");
        store.play(first);
        store.setAnchor("other", videoKey("$two", "https://vimeo.com/1"), 1);
        expect(store.getSnapshot().host).toBeNull();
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

    it("closes a video waiting hidden for its card when its room is left (the user removed from it)", () => {
        const first = video("$one");
        store.play(first);
        store.setAnchor("a1", first.key, 1);
        store.report(first.key, { playing: false, time: 30 });
        store.removeAnchor("a1");
        vi.advanceTimersByTime(LEAVE_GRACE_MS);
        expect(store.getSnapshot().video).toBe(first);
        client.emit(RoomEvent.MyMembership, { roomId: ROOM } as Room, "ban");
        expect(store.getSnapshot().video).toBeNull();
    });

    it("closes when the account is left, and forgets where the videos stopped", () => {
        const first = video("$one");
        store.play(first);
        store.report(first.key, { playing: true, time: 30 });
        dispatcher.dispatch({ action: Action.OnLoggedOut }, true);
        expect(store.getSnapshot().video).toBeNull();
        expect(store.resumePoint(first.key)).toBeUndefined();
    });

    it("goes back to the message from the window: back in its card once the card is there", () => {
        const first = video("$one");
        const frame = document.createElement("iframe");
        const postMessage = vi.fn();
        Object.defineProperty(frame, "contentWindow", { value: { postMessage } });
        store.play(first);
        store.setMedia(frame);
        store.popOut(first);
        store.report(first.key, { playing: true, time: 42 });
        store.backToMessage();
        expect(store.getSnapshot().place).toBe("window");
        // The chat opens; its card is drawn
        store.setAnchor("a1", first.key, 0.3);
        expect(store.getSnapshot()).toMatchObject({ place: "card", host: "a1" });
        // The timeline drawing it anew while it brings it into view is not leaving the chat
        store.removeAnchor("a1");
        vi.advanceTimersByTime(LEAVE_GRACE_MS * 5);
        expect(store.getSnapshot()).toMatchObject({ video: first, place: "card" });
        expect(postMessage).not.toHaveBeenCalled();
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
