/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import classNames from "classnames";

/**
 * The class of the root of User, Space and Room settings, which makes them take the whole window
 * (res/themes/intercom/css/_settings.pcss).
 */
export const SETTINGS_LAYER_CLASS = "mx_SettingsLayer";

/**
 * The class on `<html>` while a layer is in place (its `open` phase), which _settings.pcss keys the
 * app's hiding on. A class rather than `:root:has(.mx_SettingsLayer_open)`: a `:has()` on the root
 * is looked at again for every element added anywhere, which with those rules restyled most of the
 * app each time (about 80 ms on a slow machine for every message, menu or tooltip that appeared).
 */
export const SETTINGS_LAYER_OPEN_ROOT_CLASS = "mx_SettingsLayer_rootOpen";

/**
 * The class on `<html>` for as long as a layer is there, coming in and going too: what
 * `:root:has(.mx_SettingsLayer)` said, without a `:has()` on the root (see above).
 */
export const SETTINGS_LAYER_PRESENT_ROOT_CLASS = "mx_SettingsLayer_rootPresent";

/** How many layers hold each class on `<html>`; a class stays while any does. */
const rootClassHolders = new Map<string, number>();

/** Puts a class on `<html>` for a layer, until the returned function is called. */
function holdRootClass(className: string): () => void {
    rootClassHolders.set(className, (rootClassHolders.get(className) ?? 0) + 1);
    document.documentElement.classList.add(className);
    return () => {
        const left = (rootClassHolders.get(className) ?? 1) - 1;
        rootClassHolders.set(className, left);
        if (left === 0) document.documentElement.classList.remove(className);
    };
}

/** How long the layer takes to come in and to go, in ms; as the motion in _settings.pcss. */
export const SETTINGS_LAYER_MOTION_MS = 150;

/**
 * The window width below which the menu shows icons only, their names as tooltips; as the narrowest
 * breakpoint in _settings.pcss. TabbedView's `labelsHiddenBelow`.
 */
export const SETTINGS_LAYER_ICONS_ONLY_BELOW = 640;

/** The mouse's back button, as `MouseEvent.button` gives it. */
const MOUSE_BACK_BUTTON = 3;

/**
 * Where the layer is in its life:
 * - `opening`: coming in, the app still drawn under it;
 * - `open`: in place. The app under it is not drawn any more, except a call's floating window, which
 *   is drawn above the layer;
 * - `closing`: going, the app drawn under it again.
 */
type Phase = "opening" | "open" | "closing";

/** What a settings dialog needs to be the full-window layer. */
export interface SettingsLayer<A extends unknown[]> {
    /** The classes of the dialog's root. */
    className: string;
    /**
     * Closes the layer once it has gone: what the dialog calls where it would call its `onFinished`.
     * The arguments are passed on to `onFinished`.
     */
    close: (...args: A) => void;
}

/**
 * Makes a settings dialog the full-window layer: its classes, the motion it comes and goes with, and
 * the mouse's back button, which closes it as Escape does.
 *
 * @param onFinished - the dialog's own `onFinished`, called once the layer has gone
 */
export function useSettingsLayer<A extends unknown[]>(onFinished: (...args: A) => void): SettingsLayer<A> {
    const [phase, setPhase] = useState<Phase>("opening");
    const finish = useRef<() => void>(undefined);
    const onFinishedRef = useRef(onFinished);
    onFinishedRef.current = onFinished;

    const close = useCallback((...args: A): void => {
        // The first close wins, as with a dialog that is closed twice
        if (finish.current) return;
        finish.current = () => onFinishedRef.current(...args);
        setPhase("closing");
    }, []);

    // Before the paint, as the layer's own class is set, so that the app is hidden and shown again in
    // the same frame as the layer's phase changes
    useLayoutEffect(() => {
        if (phase !== "open") return;
        return holdRootClass(SETTINGS_LAYER_OPEN_ROOT_CLASS);
    }, [phase]);

    // From the layer's first frame to its last
    useLayoutEffect(() => holdRootClass(SETTINGS_LAYER_PRESENT_ROOT_CLASS), []);

    useEffect(() => {
        if (phase === "open") return;
        const timer = window.setTimeout(() => {
            if (phase === "opening") setPhase("open");
            else finish.current?.();
        }, SETTINGS_LAYER_MOTION_MS);
        return () => window.clearTimeout(timer);
    }, [phase]);

    useEffect(() => {
        const onMouseUp = (ev: MouseEvent): void => {
            if (ev.button !== MOUSE_BACK_BUTTON) return;
            // Only over the layer: not over a dialog opened from it, nor over a call's floating window
            if (!(ev.target instanceof Element) || !ev.target.closest(`.${SETTINGS_LAYER_CLASS}`)) return;
            // In a browser the button would also go back in the page's history
            ev.preventDefault();
            // Without arguments, as Escape and the close button call it (BaseDialog's onFinished)
            close(...([] as unknown[] as A));
        };
        window.addEventListener("mouseup", onMouseUp);
        return () => window.removeEventListener("mouseup", onMouseUp);
    }, [close]);

    return {
        className: classNames(SETTINGS_LAYER_CLASS, {
            mx_SettingsLayer_open: phase === "open",
            mx_SettingsLayer_closing: phase === "closing",
        }),
        close,
    };
}
