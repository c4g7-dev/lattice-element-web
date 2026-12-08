/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { type RefObject } from "react";
import { act, renderHook, waitFor } from "test-utils-rtl";
import { type MatrixClient, MatrixEvent } from "matrix-js-sdk/src/matrix";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { handOffUploadedVideo, uploadedVideoKey, useUploadedVideoInPlayer } from "./UploadedVideo";
import { MiniPlayerStore } from "./MiniPlayerStore";
import { MatrixDispatcher } from "../../dispatcher/dispatcher";
import { type MediaEventHelper } from "../../utils/MediaEventHelper";

const event = new MatrixEvent({
    type: "m.room.message",
    content: { msgtype: "m.video", body: "harbour-at-dusk.mp4", url: "mxc://example.org/video" },
    event_id: "$video",
    room_id: "!harbour:example.org",
    sender: "@nora:example.org",
    origin_server_ts: 0,
});

function playingVideo(src: string, currentTime = 0, muted = false): HTMLVideoElement {
    const video = document.createElement("video");
    Object.defineProperty(video, "currentSrc", { value: src, configurable: true });
    Object.defineProperty(video, "currentTime", { value: currentTime, writable: true });
    video.muted = muted;
    vi.spyOn(video, "pause").mockImplementation(() => {});
    return video;
}

const helper = (encrypted: boolean): MediaEventHelper =>
    ({
        media: { isEncrypted: encrypted },
        sourceBlob: { value: Promise.resolve(new Blob(["video"], { type: "video/mp4" })) },
    }) as unknown as MediaEventHelper;

describe("handOffUploadedVideo", () => {
    let store: MiniPlayerStore;

    beforeEach(() => {
        store = new MiniPlayerStore(new MatrixDispatcher(), () => null as unknown as MatrixClient);
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:own");
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    });

    afterEach(() => {
        store.dispose();
        vi.restoreAllMocks();
    });

    it("goes on in the app's player from where the video was, with the same source", async () => {
        const video = playingVideo(
            "https://matrix.example.org/_matrix/client/v1/media/download/example.org/video",
            12.5,
        );
        await handOffUploadedVideo(video, event, helper(false), store);
        expect(video.pause).toHaveBeenCalled();
        expect(store.getSnapshot().video).toEqual({
            key: uploadedVideoKey(event),
            roomId: "!harbour:example.org",
            eventId: "$video",
            title: "harbour-at-dusk.mp4",
            providerName: "",
            src: "https://matrix.example.org/_matrix/client/v1/media/download/example.org/video",
            frame: false,
            startAt: 12.5,
            objectUrl: undefined,
            uploaded: true,
        });
    });

    it("goes on from where it stopped in the app's player when its own element starts from its start", async () => {
        const src = "https://matrix.example.org/_matrix/client/v1/media/download/example.org/video";
        await handOffUploadedVideo(playingVideo(src, 12.5), event, helper(false), store);
        store.report(uploadedVideoKey(event), { playing: true, time: 48 });
        store.close();
        await handOffUploadedVideo(playingVideo(src, 0), event, helper(false), store);
        expect(store.getSnapshot().video?.startAt).toBe(48);
    });

    it("is upright in the app's player when it was filmed upright", async () => {
        const video = playingVideo("blob:tile");
        Object.defineProperty(video, "videoWidth", { value: 720 });
        Object.defineProperty(video, "videoHeight", { value: 1280 });
        await handOffUploadedVideo(video, event, helper(false), store);
        expect(store.getSnapshot().video?.portrait).toBe(true);
        const wide = playingVideo("blob:tile");
        Object.defineProperty(wide, "videoWidth", { value: 1280 });
        Object.defineProperty(wide, "videoHeight", { value: 720 });
        await handOffUploadedVideo(wide, event, helper(false), store);
        expect(store.getSnapshot().video?.portrait).toBeUndefined();
    });

    it("gives an encrypted video a source of its own, which outlives the message's tile", async () => {
        await handOffUploadedVideo(playingVideo("blob:tile"), event, helper(true), store);
        expect(store.getSnapshot().video).toMatchObject({ src: "blob:own", objectUrl: "blob:own", startAt: undefined });
        store.close();
        expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:own");
    });
});

describe("useUploadedVideoInPlayer", () => {
    afterEach(() => {
        act(() => MiniPlayerStore.instance.close());
    });

    function watch(video: HTMLVideoElement, enabled = true): { current: boolean } {
        document.body.append(video);
        const ref: RefObject<HTMLVideoElement | null> = { current: video };
        return renderHook(() => useUploadedVideoInPlayer(event, helper(false), ref, enabled)).result;
    }

    it("hands the video over once the user plays it", async () => {
        const video = playingVideo("https://matrix.example.org/video");
        const result = watch(video);
        expect(result.current).toBe(false);
        act(() => {
            video.dispatchEvent(new Event("play"));
            video.dispatchEvent(new Event("playing"));
        });
        await waitFor(() => expect(result.current).toBe(true));
        expect(MiniPlayerStore.instance.getSnapshot().video?.key).toBe(uploadedVideoKey(event));
        video.remove();
    });

    it("leaves a muted video that plays by itself where it is", () => {
        const video = playingVideo("https://matrix.example.org/video", 0, true);
        const result = watch(video);
        act(() => {
            video.dispatchEvent(new Event("play"));
            video.dispatchEvent(new Event("playing"));
        });
        expect(result.current).toBe(false);
        expect(MiniPlayerStore.instance.getSnapshot().video).toBeNull();
        video.remove();
    });

    it("waits for an encrypted video to be decrypted", () => {
        const video = playingVideo("data:video/mp4,");
        const result = watch(video);
        act(() => {
            video.dispatchEvent(new Event("play"));
            video.dispatchEvent(new Event("playing"));
        });
        expect(result.current).toBe(false);
        video.remove();
    });

    it("does nothing for an exported or inert message", () => {
        const video = playingVideo("https://matrix.example.org/video");
        const result = watch(video, false);
        act(() => {
            video.dispatchEvent(new Event("play"));
            video.dispatchEvent(new Event("playing"));
        });
        expect(result.current).toBe(false);
        video.remove();
    });
});
