/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { afterNextPaint } from "./AfterNextPaint";

describe("afterNextPaint", () => {
    let frames: FrameRequestCallback[];

    beforeEach(() => {
        vi.useFakeTimers();
        frames = [];
        vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb));
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("runs in a task after the next frame, once", () => {
        const fn = vi.fn();
        afterNextPaint(fn);
        vi.advanceTimersByTime(0);
        expect(fn).not.toHaveBeenCalled();

        // the frame's callbacks run before it is painted: not yet
        frames.forEach((cb) => cb(0));
        expect(fn).not.toHaveBeenCalled();
        vi.advanceTimersByTime(0);
        expect(fn).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(1000);
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it("does not wait more than a moment for a frame that does not come", () => {
        const fn = vi.fn();
        afterNextPaint(fn);
        vi.advanceTimersByTime(99);
        expect(fn).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(fn).toHaveBeenCalledTimes(1);

        frames.forEach((cb) => cb(0));
        vi.advanceTimersByTime(0);
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it("runs right after the current task in a hidden window, which paints nothing", async () => {
        vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
        const fn = vi.fn();
        afterNextPaint(fn);
        expect(fn).not.toHaveBeenCalled();
        await Promise.resolve();
        expect(fn).toHaveBeenCalledTimes(1);
        expect(frames).toHaveLength(0);
    });
});
