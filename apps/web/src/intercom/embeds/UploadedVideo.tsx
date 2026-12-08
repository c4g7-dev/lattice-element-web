/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type CSSProperties, type JSX, type RefObject, useEffect } from "react";
import { type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { type MediaEventContent } from "matrix-js-sdk/src/types";
import { logger } from "matrix-js-sdk/src/logger";
import { useViewModel, VideoPlaceholderView, type VideoBodyViewModel } from "@element-hq/web-shared-components";

import { type MediaEventHelper } from "../../utils/MediaEventHelper";
import { CardVideoSlot, useMiniPlayer } from "./MiniPlayer";
import { MiniPlayerStore, videoKey } from "./MiniPlayerStore";

/**
 * Uploaded videos (`m.video`) play in the mini player too: once the user plays one, the app's own
 * player takes it over from where it was, in the same box, with a pop-out button over it that puts
 * it in the mini player.
 */

interface WatchedVideo {
    videoRef: RefObject<HTMLVideoElement | null>;
    /** Whether the user started it (rather than autoplay, which is muted and stays where it is) */
    userStarted: boolean;
    handOff: (video: HTMLVideoElement) => void;
}

const watched = new Set<WatchedVideo>();
let listening = false;

function watchedFor(target: EventTarget | null): WatchedVideo | undefined {
    for (const entry of watched) if (entry.videoRef.current === target) return entry;
}

/** Whether a play was asked for by the user: a click goes with it, or the video plays with sound. */
function startedByUser(video: HTMLVideoElement): boolean {
    const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    return activation ? activation.isActive : !video.muted;
}

/**
 * Media events do not bubble, but they can be caught on their way down: one listener for all the
 * video messages, which are told apart by their element.
 */
function listen(): void {
    if (listening) return;
    listening = true;
    document.addEventListener(
        "play",
        (event) => {
            const entry = watchedFor(event.target);
            if (entry && startedByUser(event.target as HTMLVideoElement)) entry.userStarted = true;
        },
        true,
    );
    document.addEventListener(
        "playing",
        (event) => {
            const entry = watchedFor(event.target);
            const video = event.target as HTMLVideoElement;
            // An encrypted video has a stand-in source until it is decrypted, on the first play
            if (!entry?.userStarted || !video.currentSrc || video.currentSrc.startsWith("data:")) return;
            entry.userStarted = false;
            entry.handOff(video);
        },
        true,
    );
}

/** The key of an uploaded video in the store. */
export function uploadedVideoKey(mxEvent: MatrixEvent): string {
    return videoKey(mxEvent.getId() ?? "");
}

/**
 * Hands the video over to the app's player: the same source (decrypted again into a source of its
 * own for an encrypted video, which outlives the message's tile), from where it was.
 */
export async function handOffUploadedVideo(
    video: HTMLVideoElement,
    mxEvent: MatrixEvent,
    mediaEventHelper: MediaEventHelper | undefined,
    store = MiniPlayerStore.instance,
): Promise<void> {
    const roomId = mxEvent.getRoomId();
    const eventId = mxEvent.getId();
    if (!roomId || !eventId) return;
    const startAt = video.currentTime;
    video.pause();
    let src = video.currentSrc;
    let objectUrl: string | undefined;
    if (mediaEventHelper?.media.isEncrypted) {
        objectUrl = URL.createObjectURL(await mediaEventHelper.sourceBlob.value);
        src = objectUrl;
    }
    store.play({
        key: uploadedVideoKey(mxEvent),
        roomId,
        eventId,
        title: mxEvent.getContent<MediaEventContent>().body ?? "",
        providerName: "",
        src,
        frame: false,
        startAt: startAt > 0 ? startAt : undefined,
        objectUrl,
        uploaded: true,
        // A video filmed upright (with a phone) gets an upright mini player too
        ...(video.videoHeight > video.videoWidth && { portrait: true }),
    });
}

/**
 * Watches the video message's element, and hands it over to the app's player when the user plays
 * it.
 *
 * @returns whether the app's player has it now: the message then shows {@link UploadedVideoInPlayer}
 */
export function useUploadedVideoInPlayer(
    mxEvent: MatrixEvent,
    mediaEventHelper: MediaEventHelper | undefined,
    videoRef: RefObject<HTMLVideoElement | null>,
    enabled: boolean,
): boolean {
    const { video } = useMiniPlayer();

    useEffect(() => {
        if (!enabled) return;
        listen();
        const entry: WatchedVideo = {
            videoRef,
            userStarted: false,
            handOff: (element) => {
                handOffUploadedVideo(element, mxEvent, mediaEventHelper).catch((error) =>
                    logger.warn("Could not play the video in the mini player", error),
                );
            },
        };
        watched.add(entry);
        return () => {
            watched.delete(entry);
        };
    }, [enabled, mxEvent, mediaEventHelper, videoRef]);

    return enabled && video?.key === uploadedVideoKey(mxEvent);
}

/**
 * The video message's box while the app's player has it: the same size as the video was, with the
 * player in it, or "Playing in the mini player" and Bring back.
 */
export function UploadedVideoInPlayer({ mxEvent, vm }: { mxEvent: MatrixEvent; vm: VideoBodyViewModel }): JSX.Element {
    const store = MiniPlayerStore.instance;
    const { place } = useMiniPlayer(store);
    const { maxWidth, maxHeight, aspectRatio, poster } = useViewModel(vm);
    const style: CSSProperties = {
        width: maxWidth === undefined ? undefined : `min(100%, ${maxWidth}px)`,
        maxWidth,
        maxHeight,
        aspectRatio: aspectRatio ?? "16 / 9",
    };
    return (
        <VideoPlaceholderView
            state={place === "card" ? "here" : "elsewhere"}
            style={style}
            poster={poster}
            onBringBack={store.bringBack}
        >
            <CardVideoSlot videoKey={uploadedVideoKey(mxEvent)} />
        </VideoPlaceholderView>
    );
}
