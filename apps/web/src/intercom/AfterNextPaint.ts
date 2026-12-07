/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/** How long to wait at most for a frame that does not come (a window covered or about to hide). */
const MAX_WAIT_MS = 100;

/**
 * Runs `fn` once the next frame has been painted: what was committed so far (the room list's
 * highlight under the click, say) shows before `fn` does work that takes frames. A hidden window
 * (or a page without frames) paints nothing, so there `fn` runs right after the current task; and
 * if no frame comes in {@link MAX_WAIT_MS}, it runs without waiting for one.
 */
export function afterNextPaint(fn: () => void): void {
    const paints =
        typeof window !== "undefined" &&
        typeof window.requestAnimationFrame === "function" &&
        document.visibilityState !== "hidden";
    if (!paints) {
        queueMicrotask(fn);
        return;
    }
    let done = false;
    // Called only from the timers below, by which time `fallback` is set
    const run = (): void => {
        if (done) return;
        done = true;
        clearTimeout(fallback);
        fn();
    };
    const fallback = setTimeout(run, MAX_WAIT_MS);
    // the frame's callbacks run before it is painted, and a task posted from them after
    window.requestAnimationFrame(() => setTimeout(run, 0));
}
