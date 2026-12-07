/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { YOUTUBE_PLAYER_ORIGIN } from "./VideoLinks";

/**
 * When YouTube's player has played its video to the end, so that the card shows its thumbnail and
 * play button again rather than YouTube's end screen.
 *
 * The player (loaded with `enablejsapi=1`) tells its page about itself once the page says it is
 * listening, as YouTube's own iframe API does it, with messages: nothing is loaded for it. A player
 * that never answers (an older one, a refused message) is left as it was: it shows its own end
 * screen, as before.
 */

/** How often the page says it is listening until the player answers, in ms… */
export const LISTEN_INTERVAL_MS = 250;
/** …and for how long at most. */
export const LISTEN_FOR_MS = 15000;

/** The player's state once its video has ended. */
const ENDED = 0;

/** Whether a frame's address is YouTube's player. */
export function isYouTubePlayer(src: string): boolean {
    return src.startsWith(`${YOUTUBE_PLAYER_ORIGIN}/embed/`);
}

/** What the page says to the player for it to tell its state: `id` is the page's number for it. */
export function listeningMessage(id: number): string {
    return JSON.stringify({ event: "listening", id, channel: "widget" });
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

/**
 * Whether a message from the player says that its video has ended: a change of state to "ended",
 * or the state it delivers with its other news.
 */
export function isEndedMessage(data: unknown): boolean {
    const message = parse(data);
    if (!message) return false;
    if (message.event === "onStateChange") return message.info === ENDED;
    if (message.event === "infoDelivery" && message.info && typeof message.info === "object") {
        return (message.info as Record<string, unknown>).playerState === ENDED;
    }
    return false;
}

/**
 * Listens to the YouTube player in `frame` and calls `onEnded` once its video has ended.
 *
 * @returns what stops listening
 */
export function watchForEnd(frame: HTMLIFrameElement, onEnded: () => void, id = 1): () => void {
    let answered = false;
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
        if (isEndedMessage(event.data)) onEnded();
    };
    window.addEventListener("message", onMessage);
    frame.addEventListener("load", say);
    return () => {
        clearInterval(timer);
        window.removeEventListener("message", onMessage);
        frame.removeEventListener("load", say);
    };
}
