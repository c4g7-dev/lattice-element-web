/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * Which links are videos that Lattice plays itself: the same rules as Lattice for Android's.
 *
 * - YouTube, played from youtube-nocookie.com;
 * - Vimeo, played with `dnt=1`;
 * - a video file (`.mp4`, `.webm`, `.m4v`, `.mov`), played in the app's own video element.
 *
 * Only `https:` links count. Everything else (Twitch, TikTok, Instagram, X…) stays a plain card.
 * Nothing is loaded from these sites until the user presses play.
 */

/** Who plays the video. */
export type VideoProvider = "youtube" | "vimeo" | "file";

/** A video that Lattice can play, and how. */
export interface PlayableVideo {
    provider: VideoProvider;
    /**
     * What is loaded on play: the player's page for YouTube and Vimeo (in a frame), the file itself
     * for a video file (in the app's own video element).
     */
    src: string;
    /** Whether `src` is a page to show in a frame, rather than a file for a video element */
    frame: boolean;
    /** The provider's name, shown on the card: "YouTube", "Vimeo", or the file's host */
    providerName: string;
    /** Set for a video made to be watched upright (YouTube's Shorts): its card's frame is 9:16 */
    portrait?: true;
}

/** A YouTube video's ID: eleven letters, digits, `-` or `_`. */
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/** The hosts of youtube.com links. `music.youtube.com` is left out on purpose: it is a plain card. */
const YOUTUBE_HOSTS = new Set([
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
]);

const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com"]);

const VIDEO_FILE_EXTENSIONS = [".mp4", ".webm", ".m4v", ".mov"];

/** The address of YouTube's player, without cookies. */
export const YOUTUBE_PLAYER_ORIGIN = "https://www.youtube-nocookie.com";

/** The address of Vimeo's player. */
export const VIMEO_PLAYER_ORIGIN = "https://player.vimeo.com";

/**
 * Reads a start time as YouTube writes it: `90`, `90s`, `1m30s` or `1h2m3s`.
 *
 * @returns the time in whole seconds, or undefined when there is none or it cannot be read
 */
export function parseStartTime(value: string | null | undefined): number | undefined {
    if (!value) return undefined;
    let seconds: number;
    if (/^\d+$/.test(value)) {
        seconds = Number(value);
    } else {
        const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
        if (!match || (!match[1] && !match[2] && !match[3])) return undefined;
        seconds = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
    }
    return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined;
}

/** Parses a link, keeping only plain `https:` ones: no other port, no user name or password. */
function httpsUrl(link: string): URL | null {
    if (!URL.canParse(link)) return null;
    const url = new URL(link);
    if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return null;
    return url;
}

/** The ID in a YouTube link, and whether it is a Short; null when the link is not a video on YouTube. */
function youTubeId(url: URL): { id: string; short: boolean } | null {
    const host = url.hostname.toLowerCase();
    let id: string | null | undefined;
    let short = false;
    if (host === "youtu.be") {
        id = /^\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    } else if (YOUTUBE_HOSTS.has(host)) {
        if (url.pathname === "/watch" || url.pathname === "/watch/") {
            id = url.searchParams.get("v");
        } else {
            const match = /^\/(shorts|live|embed)\/([^/]+)\/?$/.exec(url.pathname);
            id = match?.[2];
            short = match?.[1] === "shorts";
        }
    }
    return id && YOUTUBE_ID.test(id) ? { id, short } : null;
}

/**
 * A YouTube video from a link to it:
 * `youtube.com/watch?v=ID`, `/shorts/ID`, `/live/ID`, `/embed/ID` (also on `www.`, `m.` and
 * youtube-nocookie.com) and `youtu.be/ID`, with a start time from `t=` or `start=`. A Short
 * (`/shorts/ID`) is upright.
 *
 * The player is asked for its events (`enablejsapi=1`), so that the card can tell when the video
 * has ended and show its thumbnail again (see `YouTubeEvents.ts`).
 */
export function youTubeVideo(link: string): PlayableVideo | null {
    const url = httpsUrl(link);
    if (!url) return null;
    const found = youTubeId(url);
    if (!found) return null;
    const start = parseStartTime(url.searchParams.get("t") ?? url.searchParams.get("start"));
    const params = new URLSearchParams({ autoplay: "1" });
    if (start !== undefined) params.set("start", String(start));
    params.set("rel", "0");
    params.set("playsinline", "1");
    params.set("enablejsapi", "1");
    const video: PlayableVideo = {
        provider: "youtube",
        src: `${YOUTUBE_PLAYER_ORIGIN}/embed/${found.id}?${params}`,
        frame: true,
        providerName: "YouTube",
    };
    if (found.short) video.portrait = true;
    return video;
}

/**
 * A Vimeo video from a link to it: `vimeo.com/<digits>[/<hash>]` or
 * `player.vimeo.com/video/<digits>` (its hash in `h=`), for unlisted videos.
 */
export function vimeoVideo(link: string): PlayableVideo | null {
    const url = httpsUrl(link);
    if (!url) return null;
    const host = url.hostname.toLowerCase();
    let id: string | undefined;
    let hash: string | null | undefined;
    if (VIMEO_HOSTS.has(host)) {
        const match = /^\/(\d+)(?:\/([A-Za-z0-9]+))?\/?$/.exec(url.pathname);
        id = match?.[1];
        hash = match?.[2];
    } else if (host === "player.vimeo.com") {
        id = /^\/video\/(\d+)\/?$/.exec(url.pathname)?.[1];
        hash = url.searchParams.get("h");
    }
    if (!id) return null;
    const params = new URLSearchParams({ autoplay: "1", dnt: "1" });
    if (hash && /^[A-Za-z0-9]+$/.test(hash)) params.set("h", hash);
    return {
        provider: "vimeo",
        src: `${VIMEO_PLAYER_ORIGIN}/video/${id}?${params}`,
        frame: true,
        providerName: "Vimeo",
    };
}

/** A video file from a link to it: an `https:` link whose path ends in a video file's extension. */
export function videoFile(link: string): PlayableVideo | null {
    const url = httpsUrl(link);
    if (!url) return null;
    const path = url.pathname.toLowerCase();
    if (!VIDEO_FILE_EXTENSIONS.some((extension) => path.endsWith(extension))) return null;
    return { provider: "file", src: url.href, frame: false, providerName: url.hostname };
}

/**
 * A video site's player made to start `seconds` in (whole seconds): YouTube's `start=` (in place of
 * the link's own), Vimeo's `#t=`. Anything else, or less than a second in, is left as it is.
 */
export function playerStartingAt(src: string, seconds: number): string {
    const start = Math.floor(seconds);
    if (!(start >= 1) || !URL.canParse(src)) return src;
    const url = new URL(src);
    if (url.origin === YOUTUBE_PLAYER_ORIGIN) url.searchParams.set("start", String(start));
    else if (url.origin === VIMEO_PLAYER_ORIGIN) url.hash = `t=${start}s`;
    else return src;
    return url.href;
}

/**
 * The video that a link (and its preview) can play, if any: the link itself is YouTube, Vimeo or a
 * video file, or the preview's `og:video` is a video file.
 *
 * @param link - the link in the message
 * @param ogVideo - the preview's `og:video`, if it has one
 */
export function playableVideo(link: string, ogVideo?: unknown): PlayableVideo | null {
    const fromLink = youTubeVideo(link) ?? vimeoVideo(link) ?? videoFile(link);
    if (fromLink) return fromLink;
    if (typeof ogVideo !== "string") return null;
    const file = videoFile(ogVideo);
    // The card stands for the page linked, so it is named after it rather than the file's host
    return file ? { ...file, providerName: httpsUrl(link)?.hostname ?? file.providerName } : null;
}
