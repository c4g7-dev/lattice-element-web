/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, {
    type JSX,
    type RefObject,
    useCallback,
    useEffect,
    useId,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import {
    UPRIGHT_SCREEN_HEIGHT,
    useCreateAutoDisposedViewModel,
    VideoMiniPlayerView,
} from "@element-hq/web-shared-components";
import { Tooltip } from "@vector-im/compound-web";
import PopOutIcon from "@vector-im/compound-design-tokens/assets/web/icons/pop-out";

import PersistedElement from "../../components/views/elements/PersistedElement";
import { type CreatePipChildren, PADDING as PIP_PADDING } from "../../components/structures/PictureInPictureDragger";
import UIStore, { UI_EVENTS } from "../../stores/UIStore";
import { _t } from "../../languageHandler";
import { VideoMiniPlayerViewModel } from "../../viewmodels/intercom/VideoMiniPlayerViewModel";
import { MiniPlayerStore, type MiniPlayerState } from "./MiniPlayerStore";
import { isYouTubePlayer, watchPlayer } from "./YouTubeEvents";

/**
 * The player of the video that plays (see {@link MiniPlayerStore}), and the places it is shown in:
 * its card, or the mini player's window in the corner, where the call's floating window is too.
 *
 * The player is one `PersistedElement` tree, drawn over whichever place holds it: an iframe moved
 * in the page loads again, so it never moves, it is only drawn somewhere else.
 */

/** The persisted tree of the video that plays: one at a time. */
export const VIDEO_PERSIST_KEY = "lattice_video";

/** In the window: over the floating windows' frame, as the call in its floating window is. */
const WINDOW_Z_INDEX = 101;

/** The visible shares of a card's anchor that are told to the store. */
const THRESHOLDS = [0, 0.1, 0.25, 0.4, 0.6, 0.8, 1];

/** Where the video plays, and what. */
export function useMiniPlayer(store = MiniPlayerStore.instance): MiniPlayerState {
    return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

/** The nearest ancestor that scrolls up and down: the timeline, for a card. */
export function scrollParent(element: HTMLElement): HTMLElement | null {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const { overflowY } = getComputedStyle(parent);
        if (overflowY === "auto" || overflowY === "scroll") return parent;
    }
    return null;
}

/**
 * The part of `rect` that `viewport` hides, as a CSS `clip-path`; null when none of it is hidden.
 */
export function clipOutside(rect: DOMRect, viewport: DOMRect): string | null {
    const top = Math.max(0, viewport.top - rect.top);
    const right = Math.max(0, rect.right - viewport.right);
    const bottom = Math.max(0, rect.bottom - viewport.bottom);
    const left = Math.max(0, viewport.left - rect.left);
    if (!top && !right && !bottom && !left) return null;
    return `inset(${top}px ${right}px ${bottom}px ${left}px)`;
}

/**
 * What the app draws over the timeline's edges: the docks of the bars to jump to the newest messages
 * and to the first unread one (what is in them, but their live regions, which are not seen)…
 */
const OVERLAY_DOCKS = ["mx_IntercomJumpToPresent", "mx_IntercomUnreadSince"];
/** …and the composer's suggestions. */
const OVERLAY_BOXES = ["mx_Autocomplete"];

/**
 * What reads the boxes of what the app draws over the edges of the timeline of `scroller`. It is
 * read once a frame, so it is made once, with live lists of the elements: they are not looked for
 * in the whole room each time.
 */
export function timelineOverlays(scroller: HTMLElement): () => DOMRect[] {
    const room = scroller.closest(".mx_RoomView") ?? scroller.parentElement;
    if (!room) return () => [];
    const docks = OVERLAY_DOCKS.map((name) => room.getElementsByClassName(name));
    const boxes = OVERLAY_BOXES.map((name) => room.getElementsByClassName(name));
    return () => {
        const rects: DOMRect[] = [];
        for (const list of docks) {
            for (const dock of list) {
                for (const child of dock.children) {
                    if (!child.hasAttribute("aria-live")) rects.push(child.getBoundingClientRect());
                }
            }
        }
        for (const list of boxes) {
            for (const box of list) rects.push(box.getBoundingClientRect());
        }
        return rects;
    };
}

/**
 * The part of the timeline (`viewport`) where a card (`rect`) can be seen: less the bands that the
 * app draws over its top and bottom edges across the card (`overlays`). The player is drawn above
 * the whole app, so without this it would cover them.
 */
export function visibleArea(viewport: DOMRect, overlays: DOMRect[], rect: DOMRect): DOMRect {
    let top = viewport.top;
    let bottom = viewport.bottom;
    const middle = (viewport.top + viewport.bottom) / 2;
    for (const overlay of overlays) {
        if (!overlay.width || !overlay.height) continue;
        if (overlay.right <= rect.left || overlay.left >= rect.right) continue;
        if (overlay.bottom <= viewport.top || overlay.top >= viewport.bottom) continue;
        if (overlay.top + overlay.height / 2 >= middle) bottom = Math.min(bottom, overlay.top);
        else top = Math.max(top, overlay.bottom);
    }
    bottom = Math.max(bottom, top);
    return {
        left: viewport.left,
        right: viewport.right,
        width: viewport.width,
        top,
        bottom,
        height: bottom - top,
        x: viewport.left,
        y: top,
    } as DOMRect;
}

/** Where a card in the timeline of `scroller` can be seen (see {@link visibleArea}). */
function visibleAreaFor(rect: DOMRect, scroller: HTMLElement, overlays: () => DOMRect[]): DOMRect {
    return visibleArea(scroller.getBoundingClientRect(), overlays(), rect);
}

/** The space kept between a card brought into view and the timeline's edge, in px. */
const REVEAL_MARGIN = 12;

/**
 * How far to scroll `viewport` down (or up, when negative) for all of `rect` to be in it, with a
 * margin: 0 when it is. Of a card taller than the viewport, its top is shown.
 */
export function scrollToShow(rect: DOMRect, viewport: DOMRect, margin = REVEAL_MARGIN): number {
    if (rect.height + 2 * margin > viewport.height) return rect.top - margin - viewport.top;
    if (rect.bottom + margin > viewport.bottom) return rect.bottom + margin - viewport.bottom;
    if (rect.top - margin < viewport.top) return rect.top - margin - viewport.top;
    return 0;
}

/** The player itself, in the persisted tree. Exported for its tests. */
export function PlayingVideo(): JSX.Element | null {
    const store = MiniPlayerStore.instance;
    const { video, place } = useMiniPlayer(store);
    const [iframe, setIframe] = useState<HTMLIFrameElement | null>(null);
    const setFrame = useCallback((element: HTMLDivElement | null) => store.setFrame(element), [store]);
    const setMedia = useCallback(
        (element: HTMLIFrameElement | HTMLVideoElement | null) => {
            store.setMedia(element);
            setIframe(element instanceof HTMLIFrameElement ? element : null);
        },
        [store],
    );

    // YouTube's player says whether it plays and where it is, and at the end of its video gives way
    // to the card's thumbnail rather than showing its end screen
    const key = video?.key;
    const youTube = !!video?.frame && isYouTubePlayer(video.src);
    useEffect(() => {
        if (!iframe || !key || !youTube) return;
        return watchPlayer(iframe, {
            onReport: (report) => store.report(key, report),
            onEnded: () => store.ended(key),
        });
    }, [iframe, key, youTube, store]);

    if (!video) return null;

    // The app's own player says it as its video element does
    const report = (element: HTMLVideoElement): void =>
        store.report(video.key, {
            playing: !element.paused,
            time: element.currentTime,
            duration: Number.isFinite(element.duration) ? element.duration : undefined,
        });

    return (
        <div ref={setFrame} className="mx_IntercomVideo">
            {video.frame ? (
                <iframe
                    key={video.key}
                    ref={setMedia}
                    className="mx_IntercomVideo_media"
                    src={video.src}
                    title={video.title}
                    allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                    allowFullScreen
                    // The page itself sends no Referer; YouTube's player wants one (see intercom-embed-referer.ts
                    // in the desktop app for the packaged app's own origin)
                    referrerPolicy="strict-origin-when-cross-origin"
                    // The player is another site's, so its own origin is what it needs; the sandbox
                    // still keeps it from navigating the app or opening anything but popups
                    // oxlint-disable-next-line react/iframe-missing-sandbox
                    sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation"
                />
            ) : (
                <video
                    key={video.key}
                    ref={setMedia}
                    className="mx_IntercomVideo_media"
                    src={video.src}
                    title={video.title}
                    controls
                    controlsList="nodownload"
                    autoPlay
                    playsInline
                    onLoadedMetadata={(event) => {
                        if (video.startAt) event.currentTarget.currentTime = video.startAt;
                        report(event.currentTarget);
                    }}
                    onPlay={(event) => {
                        store.setPaused(false);
                        report(event.currentTarget);
                    }}
                    onPause={(event) => {
                        store.setPaused(true);
                        report(event.currentTarget);
                    }}
                    onTimeUpdate={(event) => report(event.currentTarget)}
                />
            )}
            {/* An uploaded video's box is all player: its pop-out button is over the player, in its corner */}
            {video.uploaded && place === "card" && (
                <Tooltip label={_t("intercom|embeds|pop_out")}>
                    <button
                        type="button"
                        className="mx_IntercomVideo_popOut"
                        aria-label={_t("intercom|embeds|pop_out")}
                        onClick={() => store.popOut(video)}
                    >
                        <PopOutIcon width={18} height={18} />
                    </button>
                </Tooltip>
            )}
        </div>
    );
}

interface PersistedVideoProps {
    /** The place the player is drawn over */
    slot: RefObject<HTMLDivElement | null>;
    zIndex?: number;
    /** Whether to cut the player to what the timeline shows of the place (in a card) */
    clip: boolean;
}

/**
 * Draws the player over its place, and follows the place as it moves: the timeline scrolls, the
 * window is dragged. Its position is read once a frame, and the player moved when it changed.
 */
function PersistedVideo({ slot, zIndex, clip }: PersistedVideoProps): JSX.Element {
    const moveRef = useRef<(() => void) | null>(null);

    useEffect(() => {
        const store = MiniPlayerStore.instance;
        const scroller = clip && slot.current ? scrollParent(slot.current) : null;
        const overlays = scroller ? timelineOverlays(scroller) : (): DOMRect[] => [];
        let frame = 0;
        let last = "";
        const follow = (): void => {
            frame = requestAnimationFrame(follow);
            const place = slot.current;
            if (!place) return;
            const rect = place.getBoundingClientRect();
            const cut = scroller ? clipOutside(rect, visibleAreaFor(rect, scroller, overlays)) : null;
            const now = `${rect.left} ${rect.top} ${rect.width} ${rect.height} ${cut}`;
            if (now === last) return;
            last = now;
            moveRef.current?.();
            store.setClip(cut);
        };
        follow();
        return () => {
            cancelAnimationFrame(frame);
            store.setClip(null);
        };
    }, [slot, clip]);

    return (
        <PersistedElement persistKey={VIDEO_PERSIST_KEY} zIndex={zIndex} moveRef={moveRef}>
            <PlayingVideo />
        </PersistedElement>
    );
}

/**
 * The place of a video in its card (or in an uploaded video's box): it tells the store how much
 * of it is in view of the timeline, and the player is drawn over it while it is the store's host.
 */
export function CardVideoSlot({ videoKey }: { videoKey: string }): JSX.Element {
    const store = MiniPlayerStore.instance;
    const anchorId = useId();
    const ref = useRef<HTMLDivElement>(null);
    const { host, video } = useMiniPlayer(store);

    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        const scroller = scrollParent(element);
        const overlays = scroller ? timelineOverlays(scroller) : (): DOMRect[] => [];
        const observer = new IntersectionObserver(
            (entries) => {
                const entry = entries[entries.length - 1];
                const ratio = entry.isIntersecting ? entry.intersectionRatio : 0;
                // Back to the message: all of the card, not only the message's top, which the timeline
                // puts in its middle (the scroll then tells the new share). Asked at each word, so
                // that the time it is done for runs from the card's first
                const reveal = store.shouldReveal(videoKey);
                if (reveal && scroller) {
                    const rect = element.getBoundingClientRect();
                    scroller.scrollTop += scrollToShow(rect, visibleAreaFor(rect, scroller, overlays));
                }
                store.setAnchor(anchorId, videoKey, ratio);
            },
            { root: scroller, threshold: THRESHOLDS },
        );
        observer.observe(element);
        return () => {
            observer.disconnect();
            store.removeAnchor(anchorId);
        };
    }, [store, anchorId, videoKey]);

    return (
        <div ref={ref} className="mx_IntercomVideoSlot">
            {host === anchorId && video?.key === videoKey && <PersistedVideo slot={ref} clip />}
        </div>
    );
}

/** The window's screen: the player is drawn over it while the video is out of its card. */
function WindowVideoSlot({ slot }: { slot: RefObject<HTMLDivElement | null> }): JSX.Element {
    return (
        <div ref={slot} className="mx_IntercomVideoSlot">
            <PersistedVideo slot={slot} zIndex={WINDOW_Z_INDEX} clip={false} />
        </div>
    );
}

/** The least height of an upright video's screen in the window, in px, however short the app's window. */
export const MIN_UPRIGHT_SCREEN_HEIGHT = 160;

/**
 * How high an upright video's screen (a Short's) can be in the mini player's window for the window
 * to stay inside the app's window, in px; undefined for its full height ({@link UPRIGHT_SCREEN_HEIGHT}).
 *
 * The frame of the floating windows keeps clear of the window's top and bottom edges (`PADDING` of
 * `PictureInPictureDragger`), and holds the call's floating window, when there is one, over the
 * mini player.
 *
 * @param windowHeight - the app's window's height
 * @param above - what is over the mini player's window in the frame: the call's window and the gap
 * @param chrome - what the mini player's window has besides its screen: the bar and the borders
 */
export function uprightScreenHeight(windowHeight: number, above: number, chrome: number): number | undefined {
    const room = Math.floor(windowHeight - PIP_PADDING.top - PIP_PADDING.bottom - above - chrome);
    if (room >= UPRIGHT_SCREEN_HEIGHT) return undefined;
    return Math.max(MIN_UPRIGHT_SCREEN_HEIGHT, room);
}

/**
 * Tells `vm` how high an upright video's screen can be, measured from the window's screen (`slot`):
 * when the app's window changes its size, and when the frame does (a call's window comes or goes).
 */
function useUprightScreenHeight(
    vm: VideoMiniPlayerViewModel,
    slot: RefObject<HTMLDivElement | null>,
    portrait: boolean,
): void {
    useLayoutEffect(() => {
        const screen = slot.current;
        const box = screen?.closest("section");
        if (!portrait || !screen || !box) {
            vm.setScreenHeight(undefined);
            return;
        }
        const measure = (): void => {
            // The window's offsetParent is the frame (fixed), so its offsetTop is what is over it
            const chrome = box.offsetHeight - screen.offsetHeight;
            vm.setScreenHeight(uprightScreenHeight(UIStore.instance.windowHeight, box.offsetTop, chrome));
        };
        measure();
        UIStore.instance.on(UI_EVENTS.Resize, measure);
        const frame = box.parentElement;
        const observer = frame && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
        if (frame) observer?.observe(frame);
        return () => {
            UIStore.instance.off(UI_EVENTS.Resize, measure);
            observer?.disconnect();
        };
    }, [vm, slot, portrait]);
}

/** The mini player's window: upright for an upright video. */
function MiniPlayerWindow({ onStartMoving }: { onStartMoving: (event: React.MouseEvent) => void }): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(() => new VideoMiniPlayerViewModel({}));
    const slot = useRef<HTMLDivElement>(null);
    const portrait = !!useMiniPlayer().video?.portrait;
    useUprightScreenHeight(vm, slot, portrait);
    return (
        <VideoMiniPlayerView vm={vm} onStartMoving={onStartMoving}>
            <WindowVideoSlot slot={slot} />
        </VideoMiniPlayerView>
    );
}

const createMiniPlayerWindow: CreatePipChildren = ({ onStartMoving }) => (
    <MiniPlayerWindow key="lattice-video" onStartMoving={onStartMoving} />
);

/**
 * For `PipContainer`: the mini player's window while a video plays out of its card, stacked with
 * the call's floating window (if any) in the same frame, so the two never overlap.
 */
export function useMiniPlayerWindow(): CreatePipChildren | null {
    const { video, place } = useMiniPlayer();
    return video && place === "window" ? createMiniPlayerWindow : null;
}
