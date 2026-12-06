/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type ClientWidgetApi, type IWidgetApiRequest } from "matrix-widget-api";
import { logger } from "matrix-js-sdk/src/logger";

import { isBundledElementCall } from "./ShareAudioBridge";

/**
 * The widget action through which the bundled Element Call asks the desktop app about the
 * capture of its screen share: what the system's sound can be (`{ op: "caps" }`), a second capture
 * of the shared source with the system's sound without the picker (`{ op: "arm_system_audio" }`,
 * answered `{ armed }`), and what is shared (`{ op: "source" }`, for turning a screen whose frames
 * come sideways). See the desktop app's intercom-share-capture.ts.
 */
export const SHARE_CAPTURE_ACTION = "io.intercom.share_capture";

/**
 * Lets the widget behind `widgetApi` ask the desktop app about its share's capture, if it is the
 * bundled Element Call and the desktop app has it. Otherwise the action stays unknown to the
 * host, which the widget takes as "a browser's picker, nothing more".
 * @returns what to call when the widget is stopped
 */
export function attachShareCaptureBridge(widgetApi: ClientWidgetApi, widgetUrl: string): () => void {
    const capture = window.electron?.intercomShareCapture;
    if (!capture || !isBundledElementCall(widgetUrl)) return () => {};

    const onAction = (ev: CustomEvent<IWidgetApiRequest>): void => {
        ev.preventDefault(); // stop the widget API from auto-rejecting this
        const data = (ev.detail.data ?? {}) as { op?: unknown };
        let answer: Promise<object | null>;
        switch (data.op) {
            case "caps":
                answer = capture.capabilities();
                break;
            case "arm_system_audio":
                answer = capture.armSystemAudio();
                break;
            case "source":
                answer = capture.sharedSource();
                break;
            default:
                answer = Promise.reject(new Error("Unknown share capture operation"));
        }
        answer.then(
            // What is shared may be nothing at all, which the widget reads as "cannot say"
            (result) => widgetApi.transport.reply(ev.detail, { ...result }),
            (e: unknown) => {
                logger.warn("InterCom share capture request failed", e);
                widgetApi.transport.reply(ev.detail, {
                    error: { message: e instanceof Error ? e.message : String(e) },
                });
            },
        );
    };
    widgetApi.on(`action:${SHARE_CAPTURE_ACTION}`, onAction);
    return () => widgetApi.off(`action:${SHARE_CAPTURE_ACTION}`, onAction);
}
