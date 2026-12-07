/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { act, renderHook } from "test-utils-rtl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    SETTINGS_LAYER_CLASS,
    SETTINGS_LAYER_MOTION_MS,
    SETTINGS_LAYER_OPEN_ROOT_CLASS,
    SETTINGS_LAYER_PRESENT_ROOT_CLASS,
    useSettingsLayer,
} from "./SettingsLayer";

describe("useSettingsLayer", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        document.body.replaceChildren();
    });

    const classes = (className: string): string[] => className.split(" ").filter(Boolean).sort();

    /** The mouse's buttons are released over `target` */
    const mouseUp = (target: Element, button: number): MouseEvent => {
        const ev = new MouseEvent("mouseup", { button, bubbles: true, cancelable: true });
        act(() => {
            target.dispatchEvent(ev);
        });
        return ev;
    };

    it("comes in, then is in place once its motion is over", () => {
        const { result } = renderHook(() => useSettingsLayer(vi.fn()));
        expect(classes(result.current.className)).toEqual([SETTINGS_LAYER_CLASS]);

        act(() => {
            vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS - 1);
        });
        expect(classes(result.current.className)).toEqual([SETTINGS_LAYER_CLASS]);

        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(classes(result.current.className)).toEqual([SETTINGS_LAYER_CLASS, "mx_SettingsLayer_open"]);
    });

    it("marks <html> while it is in place, not while it comes in or goes, and not after it", () => {
        const root = document.documentElement.classList;
        const { result, unmount } = renderHook(() => useSettingsLayer(vi.fn()));
        expect(root.contains(SETTINGS_LAYER_OPEN_ROOT_CLASS)).toBe(false);

        act(() => {
            vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS);
        });
        expect(root.contains(SETTINGS_LAYER_OPEN_ROOT_CLASS)).toBe(true);

        act(() => {
            result.current.close();
        });
        expect(root.contains(SETTINGS_LAYER_OPEN_ROOT_CLASS)).toBe(false);

        unmount();
        expect(root.contains(SETTINGS_LAYER_OPEN_ROOT_CLASS)).toBe(false);
    });

    it("marks <html> as having a layer from its first frame to its last, as it comes in and goes too", () => {
        const root = document.documentElement.classList;
        const first = renderHook(() => useSettingsLayer(vi.fn()));
        expect(root.contains(SETTINGS_LAYER_PRESENT_ROOT_CLASS)).toBe(true);
        const second = renderHook(() => useSettingsLayer(vi.fn()));
        act(() => {
            vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS);
        });
        act(() => {
            first.result.current.close();
        });
        expect(root.contains(SETTINGS_LAYER_PRESENT_ROOT_CLASS)).toBe(true);
        first.unmount();
        expect(root.contains(SETTINGS_LAYER_PRESENT_ROOT_CLASS)).toBe(true);
        second.unmount();
        expect(root.contains(SETTINGS_LAYER_PRESENT_ROOT_CLASS)).toBe(false);
    });

    it("keeps the mark while another layer is still in place", () => {
        const root = document.documentElement.classList;
        const first = renderHook(() => useSettingsLayer(vi.fn()));
        const second = renderHook(() => useSettingsLayer(vi.fn()));
        act(() => {
            vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS);
        });

        first.unmount();
        expect(root.contains(SETTINGS_LAYER_OPEN_ROOT_CLASS)).toBe(true);
        second.unmount();
        expect(root.contains(SETTINGS_LAYER_OPEN_ROOT_CLASS)).toBe(false);
    });

    it("finishes once it has gone, with what it was closed with, and only once", () => {
        const onFinished = vi.fn();
        const { result } = renderHook(() => useSettingsLayer<[boolean?]>(onFinished));
        act(() => {
            vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS);
        });

        act(() => {
            result.current.close(true);
        });
        expect(classes(result.current.className)).toEqual([SETTINGS_LAYER_CLASS, "mx_SettingsLayer_closing"]);
        expect(onFinished).not.toHaveBeenCalled();

        // A second close while it goes changes nothing
        act(() => {
            result.current.close(false);
        });
        act(() => {
            vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS);
        });
        expect(onFinished).toHaveBeenCalledTimes(1);
        expect(onFinished).toHaveBeenCalledWith(true);
    });

    it("can be closed while it is still coming in", () => {
        const onFinished = vi.fn();
        const { result } = renderHook(() => useSettingsLayer(onFinished));

        act(() => {
            vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS / 2);
        });
        act(() => {
            result.current.close();
        });
        expect(classes(result.current.className)).toEqual([SETTINGS_LAYER_CLASS, "mx_SettingsLayer_closing"]);

        act(() => {
            vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS);
        });
        expect(onFinished).toHaveBeenCalledTimes(1);
    });

    it("calls the latest onFinished it was given", () => {
        const first = vi.fn();
        const second = vi.fn();
        const { result, rerender } = renderHook(({ onFinished }) => useSettingsLayer(onFinished), {
            initialProps: { onFinished: first },
        });
        rerender({ onFinished: second });

        act(() => {
            result.current.close();
        });
        act(() => {
            vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS);
        });
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
    });

    describe("the mouse's back button", () => {
        const layerWith = (): { inside: Element; outside: Element } => {
            const layer = document.createElement("div");
            layer.className = SETTINGS_LAYER_CLASS;
            const inside = document.createElement("button");
            layer.appendChild(inside);
            const outside = document.createElement("div");
            document.body.append(layer, outside);
            return { inside, outside };
        };

        it("closes the layer when it is pressed over it", () => {
            const onFinished = vi.fn();
            const { inside } = layerWith();
            renderHook(() => useSettingsLayer(onFinished));

            const ev = mouseUp(inside, 3);
            // Not the page's history as well
            expect(ev.defaultPrevented).toBe(true);
            act(() => {
                vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS);
            });
            expect(onFinished).toHaveBeenCalledTimes(1);
        });

        it("does nothing over what is not the layer, such as a dialog opened from it", () => {
            const onFinished = vi.fn();
            const { outside } = layerWith();
            renderHook(() => useSettingsLayer(onFinished));

            const ev = mouseUp(outside, 3);
            expect(ev.defaultPrevented).toBe(false);
            act(() => {
                vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS * 2);
            });
            expect(onFinished).not.toHaveBeenCalled();
        });

        it("does nothing for the other buttons, nor once the layer is gone", () => {
            const onFinished = vi.fn();
            const { inside } = layerWith();
            const { unmount } = renderHook(() => useSettingsLayer(onFinished));

            mouseUp(inside, 0);
            mouseUp(inside, 4);
            act(() => {
                vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS * 2);
            });
            expect(onFinished).not.toHaveBeenCalled();

            unmount();
            mouseUp(inside, 3);
            act(() => {
                vi.advanceTimersByTime(SETTINGS_LAYER_MOTION_MS * 2);
            });
            expect(onFinished).not.toHaveBeenCalled();
        });
    });
});
