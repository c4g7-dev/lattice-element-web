/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient, type Room, RoomEvent } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

import defaultDispatcher, { type MatrixDispatcher } from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { type ActionPayload } from "../../dispatcher/payloads";
import { type ViewRoomPayload } from "../../dispatcher/payloads/ViewRoomPayload";
import { MatrixClientPeg } from "../../MatrixClientPeg";

/**
 * The video that plays, and where: one at a time, in its card while the card is in view, in the
 * mini player (a small floating window) while it is not.
 *
 * The cards (and the boxes of uploaded videos) have placeholders, "anchors", that tell this store
 * how much of them is in view. The player itself lives elsewhere (see `MiniPlayer.tsx`) and is
 * drawn over the anchor it is in, or over the window, without being moved in the page: a frame
 * that moves in the page loads again.
 */

/** A video that plays. */
export interface MiniPlayerVideo {
    /** One for each card and each uploaded video: see {@link videoKey} */
    key: string;
    roomId: string;
    eventId: string;
    /** For the window's bar: the card's title, or the uploaded file's name */
    title: string;
    /** For the window's bar: "YouTube", "Vimeo", a file's host; empty for an uploaded video */
    providerName: string;
    /** What is loaded: a video site's player in a frame, or a file in the app's own video element */
    src: string;
    frame: boolean;
    /** Where the app's own player starts, in seconds: an uploaded video goes on from where it was */
    startAt?: number;
    /** An object URL made for this video, given up when it stops */
    objectUrl?: string;
    /** Set for a video made to be watched upright (YouTube's Shorts): the mini player's window is upright too */
    portrait?: boolean;
}

/** Where the video is shown: over its card's anchor, or in the floating window. */
export type MiniPlayerPlace = "card" | "window";

export interface MiniPlayerState {
    video: MiniPlayerVideo | null;
    place: MiniPlayerPlace;
    /** The anchor the video is shown over, while it is in a card */
    host: string | null;
    /** Whether the app's own player is paused */
    paused: boolean;
}

/** A video in a card goes to the window once less than this share of the card's anchor is in view… */
export const LEAVE_CARD_RATIO = 0.25;
/** …and comes back into the card once at least this share is. */
export const RETURN_TO_CARD_RATIO = 0.6;
/** How long a video just started waits for its card's anchor to say where it is, in ms. */
export const FIRST_ANCHOR_TIMEOUT_MS = 1000;
/**
 * After Back to the message, how long the card is brought wholly into view, in ms from when it first
 * tells where it is: the timeline puts the message's top in its middle, which cuts a tall card…
 */
export const REVEAL_MS = 1500;
/** …and how long the card is waited for at most, in ms from Back to the message. */
export const REVEAL_WAIT_MS = 15000;

/** The key of the video of a card (the message and the link) or of an uploaded video (the message). */
export function videoKey(eventId: string, link?: string): string {
    return link === undefined ? eventId : `${eventId} ${link}`;
}

interface Anchor {
    key: string;
    ratio: number;
}

/** The card to bring wholly into view after Back to the message. */
interface Reveal {
    key: string;
    asked: number;
    /** From the card's first word */
    until?: number;
}

const STOPPED: MiniPlayerState = { video: null, place: "window", host: null, paused: false };

export class MiniPlayerStore {
    private static internalInstance?: MiniPlayerStore;

    public static get instance(): MiniPlayerStore {
        MiniPlayerStore.internalInstance ??= new MiniPlayerStore();
        return MiniPlayerStore.internalInstance;
    }

    private state: MiniPlayerState = STOPPED;
    private readonly listeners = new Set<() => void>();
    private readonly anchors = new Map<string, Anchor>();
    /** Set while a video just started waits for its card's anchor */
    private firstAnchorTimer?: ReturnType<typeof setTimeout>;
    private client?: MatrixClient;
    private media: HTMLVideoElement | HTMLIFrameElement | null = null;
    private frame: HTMLElement | null = null;
    private reveal?: Reveal;
    /** The video to show full screen once its player is there: see {@link playFullScreen} */
    private fullScreenOnceMade?: string;
    private readonly dispatcherRef: string;

    public constructor(
        private readonly dispatcher: MatrixDispatcher = defaultDispatcher,
        private readonly getClient: () => MatrixClient | null = () => MatrixClientPeg.get(),
    ) {
        this.dispatcherRef = dispatcher.register(this.onAction);
    }

    /** Stops the video and stops listening (the app's store lives as long as the app). */
    public dispose(): void {
        this.close();
        this.dispatcher.unregister(this.dispatcherRef);
        this.listeners.clear();
    }

    public subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    public getSnapshot = (): MiniPlayerState => this.state;

    private setState(changes: Partial<MiniPlayerState>): void {
        const next = { ...this.state, ...changes };
        if ((Object.keys(changes) as (keyof MiniPlayerState)[]).every((key) => next[key] === this.state[key])) return;
        this.state = next;
        for (const listener of this.listeners) listener();
    }

    /**
     * Plays a video, closing the one that played. It is taken to be in its card, where it was just
     * started, until the card's anchor tells otherwise or does not tell at all.
     */
    public play(video: MiniPlayerVideo): void {
        this.release();
        this.watchClient();
        this.firstAnchorTimer = setTimeout(() => {
            this.firstAnchorTimer = undefined;
            this.update();
        }, FIRST_ANCHOR_TIMEOUT_MS);
        this.state = { ...STOPPED, video, place: "card" };
        this.update(true);
    }

    /** Stops the video. */
    public close = (): void => {
        if (!this.state.video) return;
        this.release();
        this.setState(STOPPED);
    };

    /**
     * Told when a video has played to its end: it stops, so that its card shows its thumbnail and
     * play button again rather than the site's end screen, and the window closes.
     */
    public ended(key: string): void {
        if (this.state.video?.key === key) this.close();
    }

    /** Whether the video of this key is the one playing. */
    public isPlaying(key: string): boolean {
        return this.state.video?.key === key;
    }

    /**
     * Tells how much of an anchor is in view.
     *
     * @param anchorId - the anchor, unique on the page
     * @param key - the video its card is for
     * @param ratio - the share of it in view, 0 to 1
     */
    public setAnchor(anchorId: string, key: string, ratio: number): void {
        this.anchors.set(anchorId, { key, ratio });
        this.update();
    }

    /** Tells that an anchor is gone. */
    public removeAnchor(anchorId: string): void {
        if (!this.anchors.delete(anchorId)) return;
        this.update();
    }

    private update(forceEmit = false): void {
        const video = this.state.video;
        if (!video) return;
        const anchorsOfVideo = [...this.anchors].filter(([, anchor]) => anchor.key === video.key);
        let host = this.state.host;
        const current = host ? this.anchors.get(host) : undefined;
        if (!current || current.key !== video.key || current.ratio < LEAVE_CARD_RATIO) host = null;
        if (!host) {
            // A video just started is in view where it was started: it needs less to stay there
            const needed = this.firstAnchorTimer ? LEAVE_CARD_RATIO : RETURN_TO_CARD_RATIO;
            host = anchorsOfVideo.find(([, anchor]) => anchor.ratio >= needed)?.[0] ?? null;
        }
        if (anchorsOfVideo.length && this.firstAnchorTimer) {
            clearTimeout(this.firstAnchorTimer);
            this.firstAnchorTimer = undefined;
        }
        const place: MiniPlayerPlace = host || this.firstAnchorTimer ? "card" : "window";
        if (forceEmit) {
            this.state = { ...this.state, host, place };
            for (const listener of this.listeners) listener();
        } else {
            this.setState({ host, place });
        }
    }

    /** Opens the video's chat and scrolls to its message, where the video goes back into its card. */
    public backToMessage = (): void => {
        const video = this.state.video;
        if (!video) return;
        this.reveal = { key: video.key, asked: Date.now() };
        this.dispatcher.dispatch<ViewRoomPayload>({
            action: Action.ViewRoom,
            room_id: video.roomId,
            event_id: video.eventId,
            highlighted: true,
            scroll_into_view: true,
            metricsTrigger: undefined,
        });
    };

    /**
     * Whether the card of this video is to be brought wholly into view (see {@link REVEAL_MS}):
     * asked by the card each time it tells how much of it is in view.
     */
    public shouldReveal(key: string): boolean {
        const reveal = this.reveal;
        if (reveal?.key !== key) return false;
        const now = Date.now();
        reveal.until ??= now + REVEAL_MS;
        if (now > reveal.until || now > reveal.asked + REVEAL_WAIT_MS) {
            this.reveal = undefined;
            return false;
        }
        return true;
    }

    /** Shows the player full screen: it is called from a click, as browsers want. */
    public fullScreen = (): void => {
        void this.media?.requestFullscreen?.().catch(() => {
            // Refused (no click to go with it, or not allowed): it stays as it was
        });
    };

    /**
     * Shows a card's video full screen, from the card's button: the player as it is when the video
     * plays, or else the video started and its player shown full screen as soon as it is made (a
     * moment after the click, well within the time a browser lets a click ask for full screen).
     * The player is not moved: Escape gives it back to where it was, still playing.
     */
    public playFullScreen(video: MiniPlayerVideo): void {
        if (this.state.video?.key === video.key) {
            this.fullScreen();
            return;
        }
        this.play(video);
        this.fullScreenOnceMade = video.key;
    }

    /** Plays or pauses the app's own player. */
    public togglePaused = (): void => {
        const media = this.media;
        if (!(media instanceof HTMLVideoElement)) return;
        if (media.paused) void media.play().catch(() => {});
        else media.pause();
    };

    /** Told by the app's own player when it plays or pauses. */
    public setPaused(paused: boolean): void {
        this.setState({ paused });
    }

    /** The element that plays: a frame or a video element. */
    public setMedia(media: HTMLVideoElement | HTMLIFrameElement | null): void {
        this.media = media;
        if (media && this.fullScreenOnceMade && this.fullScreenOnceMade === this.state.video?.key) {
            this.fullScreenOnceMade = undefined;
            this.fullScreen();
        }
    }

    /** The box around the player, which is cut to what is in view of the timeline while in a card. */
    public setFrame(frame: HTMLElement | null): void {
        this.frame = frame;
    }

    /**
     * Cuts the player to the part of its card that is in view of the timeline, as a CSS
     * `clip-path`; null shows all of it.
     */
    public setClip(clip: string | null): void {
        if (this.frame) this.frame.style.clipPath = clip ?? "";
    }

    private watchClient(): void {
        const client = this.getClient();
        if (!client) return;
        this.client = client;
        client.on(RoomEvent.MyMembership, this.onMyMembership);
    }

    /** Lets go of what the video held: the timer, the object URL, the client's events. */
    private release(): void {
        if (this.firstAnchorTimer) clearTimeout(this.firstAnchorTimer);
        this.firstAnchorTimer = undefined;
        this.reveal = undefined;
        this.fullScreenOnceMade = undefined;
        if (this.state.video?.objectUrl) URL.revokeObjectURL(this.state.video.objectUrl);
        this.client?.off(RoomEvent.MyMembership, this.onMyMembership);
        this.client = undefined;
        this.setClip(null);
    }

    /** The video's room being left closes it. */
    private onMyMembership = (room: Room, membership: string): void => {
        if (room.roomId === this.state.video?.roomId && membership !== KnownMembership.Join) this.close();
    };

    /** Leaving the account closes it. */
    private onAction = (payload: ActionPayload): void => {
        if (payload.action === Action.OnLoggedOut || payload.action === "logout") this.close();
    };
}
