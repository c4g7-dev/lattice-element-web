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
 * come sideways). On Windows also the apps with windows (`{ op: "list_apps" }`, answered
 * `{ supported, apps }`) and a second capture with one app's sound (`{ op: "arm_app_audio", app }`,
 * the app named by its program file or `*` for the shared window's, answered `{ armed, reason? }`);
 * the desktop app looks the process up itself. See the desktop app's intercom-share-capture.ts.
 *
 * The call may send several shares (round 24): `{ op: "begin_capture", share }` says the next
 * picker is for that share, and `arm_system_audio`, `source` and `arm_app_audio` name the share
 * they are about with `share` (1 to 3; the first where absent).
 *
 * From round 25 a share's picture can be captured again without the picker, where `caps` says
 * `recapture`: `{ op: "arm_recapture", share? }`, answered `{ armed }`, for a quality changed while
 * the share runs that its capture did not follow. And a grant lives no longer than its share: the
 * call says when a share is on (`{ op: "share_started", share? }`) and off (`share_ended`: stopped,
 * its capture ended, or failed to start), and nothing is armed for a share that is not on. When the
 * widget stops, every grant is forgotten.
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
        const data = (ev.detail.data ?? {}) as { op?: unknown; share?: unknown };
        // A further share by its number; the first is asked about exactly as before there were several
        const share =
            typeof data.share === "number" && Number.isInteger(data.share) && data.share > 1 && data.share <= 3
                ? data.share
                : undefined;
        let answer: Promise<object | null>;
        switch (data.op) {
            case "caps":
                answer = capture.capabilities();
                break;
            case "begin_capture":
                answer =
                    share === undefined
                        ? Promise.reject(new Error("No share given"))
                        : (capture.beginCapture?.(share) ??
                          Promise.reject(new Error("Unknown share capture operation")));
                break;
            case "arm_system_audio":
                answer = share === undefined ? capture.armSystemAudio() : capture.armSystemAudio(share);
                break;
            case "share_started":
                answer =
                    capture.shareStarted?.(share ?? 1) ?? Promise.reject(new Error("Unknown share capture operation"));
                break;
            case "share_ended":
                answer =
                    capture.shareEnded?.(share ?? 1) ?? Promise.reject(new Error("Unknown share capture operation"));
                break;
            case "arm_recapture":
                answer =
                    (share === undefined ? capture.armRecapture?.() : capture.armRecapture?.(share)) ??
                    Promise.resolve({ armed: false });
                break;
            case "source":
                answer = share === undefined ? capture.sharedSource() : capture.sharedSource(share);
                break;
            case "list_apps":
                answer = capture.listApps?.() ?? Promise.resolve({ supported: false, apps: [] });
                break;
            case "arm_app_audio": {
                const app = (data as { app?: unknown }).app;
                if (typeof app !== "string") {
                    answer = Promise.reject(new Error("No app given"));
                    break;
                }
                answer =
                    (share === undefined ? capture.armAppAudio?.(app) : capture.armAppAudio?.(app, share)) ??
                    Promise.resolve({ armed: false, reason: "unsupported" });
                break;
            }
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
    return () => {
        widgetApi.off(`action:${SHARE_CAPTURE_ACTION}`, onAction);
        // The call is gone (closed or hung up): none of its shares' grants may be used again
        capture.forgetShares?.().catch((e: unknown) => logger.warn("InterCom could not forget the shares", e));
    };
}
