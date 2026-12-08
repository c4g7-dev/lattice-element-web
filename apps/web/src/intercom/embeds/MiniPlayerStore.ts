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
import SettingsStore from "../../settings/SettingsStore";
import { playerStartingAt } from "./VideoLinks";
import { isYouTubePlayer, sendCommand } from "./YouTubeEvents";

/**
 * The video that plays, and where: one at a time, in its card or in the mini player (a small
 * floating window), where the user puts it.
 *
 * A video plays where it was started: in its card, or in the window from its card's pop-out button.
 * It goes from one to the other when the user says so (the pop-out button, Bring back, Back to the
 * message), and not by itself, but for one setting, off by default (`Lattice.popOutVideoOnLeave`):
 * a video playing in its card then goes on in the window when its chat is left. Otherwise leaving
 * the chat (its card goes away) pauses a video that plays and leaves a paused one as it is: hidden,
 * it waits for its card, where it is shown again at the same moment. A card scrolled out of view
 * keeps its video, cut to what is seen of the card.
 *
 * Whether a video plays is what its player says: the app's own video element, or YouTube's player
 * by its events (see `YouTubeEvents.ts`). A player that says nothing (Vimeo's, or YouTube's with its
 * events blocked) never goes to the window by itself; when its chat is left it stops, as it could
 * neither be seen nor paused.
 *
 * A video stopped (closed, or replaced by another) keeps the moment it reached: its card shows it,
 * and the video goes on from there when it is played again.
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
    /**
     * Set for a video sent in the chat (`m.video`): its box has no corner of its own for the pop-out
     * button, which is over the player instead
     */
    uploaded?: boolean;
}

/**
 * Where the video is:
 * - `card`: in its card, drawn over the card's anchor while there is one, and hidden while there is
 *   none (its chat was left);
 * - `window`: in the mini player, until it is brought back or closed; its card shows a placeholder.
 */
export type MiniPlayerPlace = "card" | "window";

export interface MiniPlayerState {
    video: MiniPlayerVideo | null;
    place: MiniPlayerPlace;
    /** The anchor the video is shown over, while it is in a card */
    host: string | null;
    /** Whether the app's own player is paused */
    paused: boolean;
}

/** What a player says of itself. */
export interface PlayerReport {
    /** Whether it plays: playing, or loading more of the video to go on playing */
    playing: boolean;
    /** Where it is, in seconds from the start, once it has said */
    time?: number;
    /** How long its video is, in seconds, once it has said */
    duration?: number;
}

/** Where a video stopped, for its card and for when it plays again. */
export interface ResumePoint {
    /** Seconds from the start */
    time: number;
    /** Seconds, if its player said */
    duration?: number;
}

/**
 * The places of one card: the main timeline's and the thread panel's (a thread's root). The video
 * moves to another one that is well in view (this share of it) when its own is out of view (less
 * than this one).
 */
export const RETURN_TO_CARD_RATIO = 0.6;
export const LEAVE_CARD_RATIO = 0.25;
/** How long a video just started waits for its card's anchor to say where it is, in ms. */
export const FIRST_ANCHOR_TIMEOUT_MS = 1000;
/**
 * How long a video's card can be gone before its chat counts as left, in ms: the timeline draws a
 * card anew at once when it draws its message again.
 */
export const LEAVE_GRACE_MS = 300;
/**
 * After Back to the message, how long the card is brought wholly into view, in ms from when it first
 * tells where it is: the timeline puts the message's top in its middle, which cuts a tall card…
 */
export const REVEAL_MS = 1500;
/** …and how long the card is waited for at most, in ms from Back to the message. */
export const REVEAL_WAIT_MS = 15000;
/** A video stopped less than this far in, in seconds, starts again from its start… */
export const MIN_RESUME_S = 1;
/** …and so does one stopped less than this before its end. */
export const RESUME_END_MARGIN_S = 2;
/** How many videos keep where they stopped: the last ones stopped. */
export const MAX_RESUME_POINTS = 50;

/** The setting that pops a video playing in its card out into the window when its chat is left. */
export const POP_OUT_ON_LEAVE_SETTING = "Lattice.popOutVideoOnLeave";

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
    /** Set while the video waits for its card's anchor: just started, or its card gone */
    private cardTimer?: ReturnType<typeof setTimeout>;
    private client?: MatrixClient;
    private media: HTMLVideoElement | HTMLIFrameElement | null = null;
    private frame: HTMLElement | null = null;
    private reveal?: Reveal;
    /** After Back to the message: the video goes back into its card once the card is there */
    private returning?: { key: string; until: number };
    /** The video to show full screen once its player is there: see {@link playFullScreen} */
    private fullScreenOnceMade?: string;
    /** What the player of the video says of itself; unknown until it says something */
    private playback?: PlayerReport;
    /** Where the videos stopped, the last one stopped last */
    private readonly resumePoints = new Map<string, ResumePoint>();
    private readonly dispatcherRef: string;

    public constructor(
        private readonly dispatcher: MatrixDispatcher = defaultDispatcher,
        private readonly getClient: () => MatrixClient | null = () => MatrixClientPeg.get(),
        private readonly popOutOnLeave: () => boolean = () => SettingsStore.getValue(POP_OUT_ON_LEAVE_SETTING),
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

    private emit(): void {
        for (const listener of this.listeners) listener();
    }

    private setState(changes: Partial<MiniPlayerState>): void {
        const next = { ...this.state, ...changes };
        if ((Object.keys(changes) as (keyof MiniPlayerState)[]).every((key) => next[key] === this.state[key])) return;
        this.state = next;
        this.emit();
    }

    /**
     * Plays a video, closing the one that played (which keeps where it stopped), from where it
     * stopped itself if it played before. In its card, it is taken to be there, where it was just
     * started, until the card's anchor tells otherwise or does not tell at all.
     *
     * @param place - in its card (its play button), or in the window (its pop-out button)
     */
    public play(video: MiniPlayerVideo, place: MiniPlayerPlace = "card"): void {
        this.release();
        this.watchClient();
        this.state = { ...STOPPED, video: this.fromWhereItStopped(video), place };
        if (place === "card") this.waitForCard(FIRST_ANCHOR_TIMEOUT_MS);
        this.update(true);
    }

    /** The video, made to start where it stopped, if it did; that moment is then forgotten. */
    private fromWhereItStopped(video: MiniPlayerVideo): MiniPlayerVideo {
        const point = this.resumePoints.get(video.key);
        if (!point) return video;
        this.resumePoints.delete(video.key);
        if (video.frame) return { ...video, src: playerStartingAt(video.src, point.time) };
        // An uploaded video handed over from its own element goes on from there, if it was played in it
        return video.startAt !== undefined && video.startAt >= MIN_RESUME_S ? video : { ...video, startAt: point.time };
    }

    /** Stops the video: its card shows where it stopped. */
    public close = (): void => {
        if (!this.state.video) return;
        this.release();
        this.setState(STOPPED);
    };

    /**
     * Told when a video has played to its end: it stops, so that its card shows its thumbnail and
     * play button again rather than the site's end screen, and the window closes. It starts from
     * its start when it is played again.
     */
    public ended(key: string): void {
        if (this.state.video?.key !== key) return;
        this.release(false);
        this.resumePoints.delete(key);
        this.setState(STOPPED);
    }

    /** Whether the video of this key is the one that plays (in its card, hidden, or in the window). */
    public isPlaying(key: string): boolean {
        return this.state.video?.key === key;
    }

    /** Where the video of this key stopped, if it did: not while it plays. */
    public resumePoint(key: string): ResumePoint | undefined {
        return this.isPlaying(key) ? undefined : this.resumePoints.get(key);
    }

    /** Told by the player what it says of itself: whether it plays, and where it is. */
    public report(key: string, report: PlayerReport): void {
        if (this.state.video?.key !== key) return;
        this.playback = {
            playing: report.playing,
            time: report.time ?? this.playback?.time,
            duration: report.duration ?? this.playback?.duration,
        };
    }

    /**
     * The pop-out button of a card: its video in the window, going on from where it is, or started
     * there (from where it stopped) if it does not play.
     */
    public popOut(video: MiniPlayerVideo): void {
        if (this.state.video?.key !== video.key) {
            this.play(video, "window");
            return;
        }
        this.returning = undefined;
        this.stopWaiting();
        this.setState({ place: "window", host: null });
    }

    /** Bring back, on the card of the video in the window: the video back in its card, going on. */
    public bringBack = (): void => {
        if (!this.state.video || this.state.place !== "window") return;
        this.returning = undefined;
        this.state = { ...this.state, place: "card", host: null };
        this.update(true);
    };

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
        let place = this.state.place;
        // After Back to the message: back in its card once the card is there
        if (place === "window" && this.returning?.key === video.key && anchorsOfVideo.length) {
            if (Date.now() <= this.returning.until) place = "card";
            this.returning = undefined;
        }
        let host: string | null = null;
        if (place === "card") {
            host = this.hostAmong(anchorsOfVideo);
            if (host) this.stopWaiting();
            else this.waitForCard(LEAVE_GRACE_MS);
        }
        if (forceEmit) {
            this.state = { ...this.state, host, place };
            this.emit();
        } else {
            this.setState({ host, place });
        }
    }

    /**
     * The anchor to draw the video over: the one it is over while it is there, or the one most in
     * view; another one (the thread panel's) well in view while its own is out of view.
     */
    private hostAmong(anchorsOfVideo: [string, Anchor][]): string | null {
        let best: [string, Anchor] | undefined;
        for (const entry of anchorsOfVideo) if (!best || entry[1].ratio > best[1].ratio) best = entry;
        const current = this.state.host ? this.anchors.get(this.state.host) : undefined;
        if (current && current.key === this.state.video?.key) {
            if (current.ratio < LEAVE_CARD_RATIO && best && best[1].ratio >= RETURN_TO_CARD_RATIO) return best[0];
            return this.state.host;
        }
        return best?.[0] ?? null;
    }

    private waitForCard(ms: number): void {
        if (this.cardTimer) return;
        this.cardTimer = setTimeout(() => {
            this.cardTimer = undefined;
            this.checkCardGone();
        }, ms);
    }

    private stopWaiting(): void {
        if (this.cardTimer) clearTimeout(this.cardTimer);
        this.cardTimer = undefined;
    }

    /** The video's card has not come (back): its chat was left, unless it opens again for Back to the message. */
    private checkCardGone(): void {
        const video = this.state.video;
        if (!video || this.state.place !== "card" || this.state.host) return;
        const reveal = this.reveal;
        if (reveal?.key === video.key && Date.now() < reveal.asked + REVEAL_WAIT_MS) {
            this.waitForCard(LEAVE_GRACE_MS);
            return;
        }
        this.leftCard();
    }

    /**
     * The video's chat was left while the video was in its card: a video that plays pauses (or goes
     * on in the window, with the setting); a paused one stays as it is. A player that has said
     * nothing of itself cannot be paused, nor be known to play: it stops.
     */
    private leftCard(): void {
        const playback = this.playback;
        if (!playback) {
            this.close();
            return;
        }
        if (!playback.playing) return;
        if (this.popOutOnLeave()) {
            this.setState({ place: "window", host: null });
            return;
        }
        this.pauseMedia();
    }

    /** Pauses the player: the app's own, or YouTube's (it says so when it has). */
    private pauseMedia(): void {
        const media = this.media;
        if (media instanceof HTMLVideoElement) {
            media.pause();
        } else if (media instanceof HTMLIFrameElement && this.state.video && isYouTubePlayer(this.state.video.src)) {
            sendCommand(media, "pauseVideo");
        }
    }

    /**
     * Back to the message: opens the video's chat and scrolls to its message, where the video goes
     * back into its card, if it was in the window.
     */
    public backToMessage = (): void => {
        const video = this.state.video;
        if (!video) return;
        const now = Date.now();
        this.reveal = { key: video.key, asked: now };
        if (this.state.place === "window") {
            this.returning = { key: video.key, until: now + REVEAL_WAIT_MS };
            this.update();
        }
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

    /**
     * Lets go of what the video held: the timer, the object URL, the client's events; and keeps
     * where it stopped, unless told not to.
     */
    private release(keepWhereStopped = true): void {
        const video = this.state.video;
        if (video && keepWhereStopped) this.keepWhereStopped(video.key);
        this.stopWaiting();
        this.reveal = undefined;
        this.returning = undefined;
        this.fullScreenOnceMade = undefined;
        this.playback = undefined;
        if (video?.objectUrl) URL.revokeObjectURL(video.objectUrl);
        this.client?.off(RoomEvent.MyMembership, this.onMyMembership);
        this.client = undefined;
        this.setClip(null);
    }

    /** Keeps where the video stopped, as its player last said: not its very start or its end. */
    private keepWhereStopped(key: string): void {
        const time = this.playback?.time;
        const duration = this.playback?.duration;
        if (time === undefined) return;
        this.resumePoints.delete(key);
        if (time < MIN_RESUME_S || (duration !== undefined && time > duration - RESUME_END_MARGIN_S)) return;
        this.resumePoints.set(key, duration === undefined ? { time } : { time, duration });
        const oldest = this.resumePoints.keys().next().value;
        if (this.resumePoints.size > MAX_RESUME_POINTS && oldest !== undefined) this.resumePoints.delete(oldest);
    }

    /** The video's room being left (or the user removed from it) closes it. */
    private onMyMembership = (room: Room, membership: string): void => {
        if (room.roomId === this.state.video?.roomId && membership !== KnownMembership.Join) this.close();
    };

    /** Leaving the account closes it, and forgets where the videos stopped. */
    private onAction = (payload: ActionPayload): void => {
        if (payload.action === Action.OnLoggedOut || payload.action === "logout") {
            this.close();
            this.resumePoints.clear();
        }
    };
}
