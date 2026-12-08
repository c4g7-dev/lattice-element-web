/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { YOUTUBE_PLAYER_ORIGIN } from "./VideoLinks";
import type { PlayerReport } from "./MiniPlayerStore";

/**
 * What YouTube's player says of itself: whether it plays, where it is, and when its video has
 * ended; and what it is told to do (pause).
 *
 * The player (loaded with `enablejsapi=1`) tells its page about itself once the page says it is
 * listening, as YouTube's own iframe API does it, with messages: nothing is loaded for it. A player
 * that never answers (an older one, a refused message, its events blocked) tells nothing: the app
 * then does not know whether it plays, and treats it so (see `MiniPlayerStore`).
 */

/** How often the page says it is listening until the player answers, in ms… */
export const LISTEN_INTERVAL_MS = 250;
/** …and for how long at most. */
export const LISTEN_FOR_MS = 15000;

/**
 * The player's states, as its API numbers them: not started yet, ended, playing, paused, loading
 * more of the video (to go on playing), and cued (shown, not started).
 */
export const PlayerState = {
    Unstarted: -1,
    Ended: 0,
    Playing: 1,
    Paused: 2,
    Buffering: 3,
    Cued: 5,
} as const;

/** Whether a frame's address is YouTube's player. */
export function isYouTubePlayer(src: string): boolean {
    return src.startsWith(`${YOUTUBE_PLAYER_ORIGIN}/embed/`);
}

/** What the page says to the player for it to tell its state: `id` is the page's number for it. */
export function listeningMessage(id: number): string {
    return JSON.stringify({ event: "listening", id, channel: "widget" });
}

/** What the page says to the player to have it do something, as YouTube's iframe API does it. */
export function commandMessage(func: string, args: unknown[] = [], id = 1): string {
    return JSON.stringify({ event: "command", func, args, id, channel: "widget" });
}

/** Tells the YouTube player in `frame` to do something: `pauseVideo`, `seekTo`… */
export function sendCommand(frame: HTMLIFrameElement, func: string, args: unknown[] = []): void {
    frame.contentWindow?.postMessage(commandMessage(func, args), YOUTUBE_PLAYER_ORIGIN);
}

function parse(data: unknown): Record<string, unknown> | null {
    let message = data;
    if (typeof data === "string") {
        try {
            message = JSON.parse(data);
        } catch {
            return null;
        }
    }
    return message && typeof message === "object" ? (message as Record<string, unknown>) : null;
}

/** Whether a message from the player is one of its own: it has answered. */
export function isPlayerMessage(data: unknown): boolean {
    return typeof parse(data)?.event === "string";
}

/** What a message from the player tells of it: its state, where it is and how long its video is. */
export interface PlayerNews {
    state?: number;
    /** Seconds from the start */
    time?: number;
    /** Seconds */
    duration?: number;
}

const finite = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isFinite(value) ? value : undefined;

/**
 * What a message from the player tells: a change of state, or its news (`infoDelivery`, and
 * `initialDelivery` once it is ready), which carry its state and where it is when they change.
 * Null for a message that tells none of it.
 */
export function readPlayerMessage(data: unknown): PlayerNews | null {
    const message = parse(data);
    if (!message) return null;
    if (message.event === "onStateChange") {
        const state = finite(message.info);
        return state === undefined ? null : { state };
    }
    if ((message.event === "infoDelivery" || message.event === "initialDelivery") && message.info) {
        if (typeof message.info !== "object") return null;
        const info = message.info as Record<string, unknown>;
        const news: PlayerNews = {};
        const state = finite(info.playerState);
        const time = finite(info.currentTime);
        const duration = finite(info.duration);
        if (state !== undefined) news.state = state;
        if (time !== undefined) news.time = time;
        if (duration !== undefined && duration > 0) news.duration = duration;
        return Object.keys(news).length ? news : null;
    }
    return null;
}

/** Whether the player plays in a state: playing, or loading more of the video to go on playing. */
export function isPlayingState(state: number): boolean {
    return state === PlayerState.Playing || state === PlayerState.Buffering;
}

export interface PlayerWatch {
    /** What the player says of itself, each time it says something, once its state is known */
    onReport: (report: PlayerReport) => void;
    /** Its video has played to its end */
    onEnded: () => void;
}

/**
 * Listens to the YouTube player in `frame`: tells whether it plays and where it is, as it says it,
 * and when its video has ended.
 *
 * @returns what stops listening
 */
export function watchPlayer(frame: HTMLIFrameElement, { onReport, onEnded }: PlayerWatch, id = 1): () => void {
    let answered = false;
    let state: number | undefined;
    let time: number | undefined;
    let duration: number | undefined;
    const say = (): void => {
        frame.contentWindow?.postMessage(listeningMessage(id), YOUTUBE_PLAYER_ORIGIN);
    };
    const started = Date.now();
    const timer = setInterval(() => {
        if (answered || Date.now() - started > LISTEN_FOR_MS) clearInterval(timer);
        else say();
    }, LISTEN_INTERVAL_MS);
    const onMessage = (event: MessageEvent): void => {
        if (event.source !== frame.contentWindow || event.origin !== YOUTUBE_PLAYER_ORIGIN) return;
        if (isPlayerMessage(event.data)) answered = true;
        const news = readPlayerMessage(event.data);
        if (!news) return;
        state = news.state ?? state;
        time = news.time ?? time;
        duration = news.duration ?? duration;
        if (news.state === PlayerState.Ended) {
            onEnded();
            return;
        }
        if (state !== undefined) onReport({ playing: isPlayingState(state), time, duration });
    };
    window.addEventListener("message", onMessage);
    frame.addEventListener("load", say);
    return () => {
        clearInterval(timer);
        window.removeEventListener("message", onMessage);
        frame.removeEventListener("load", say);
    };
}
