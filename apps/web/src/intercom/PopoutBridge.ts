/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type ClientWidgetApi, type IWidgetApiRequest } from "matrix-widget-api";
import { logger } from "matrix-js-sdk/src/logger";

import { isBundledElementCall } from "./ShareAudioBridge";

/**
 * The widget action through which the bundled Element Call asks the desktop app to keep one of its
 * pop-out windows above the others (round 25): whether it can (`{ op: "caps" }`, answered
 * `{ onTop }`), and to (`{ op: "on_top", name, on }`, the window by the name the call opened it with,
 * answered `{ onTop }` with whether it is above them now). The desktop app answers about the call's
 * own pop-outs only. See the desktop app's intercom-popout.ts.
 */
export const POPOUT_ACTION = "io.intercom.popout";

/**
 * Lets the widget behind `widgetApi` have its pop-out windows kept on top, if it is the bundled
 * Element Call and the desktop app can. Otherwise the action stays unknown to the host, which the
 * widget takes as "no such thing here", and the pop-out offers nothing of the kind.
 * @returns what to call when the widget is stopped
 */
export function attachPopoutBridge(widgetApi: ClientWidgetApi, widgetUrl: string): () => void {
    const popout = window.electron?.intercomPopout;
    if (!popout || !isBundledElementCall(widgetUrl)) return () => {};

    const onAction = (ev: CustomEvent<IWidgetApiRequest>): void => {
        ev.preventDefault(); // stop the widget API from auto-rejecting this
        const data = (ev.detail.data ?? {}) as { op?: unknown; name?: unknown; on?: unknown };
        let answer: Promise<object>;
        switch (data.op) {
            case "caps":
                answer = popout.capabilities();
                break;
            case "on_top":
                answer =
                    typeof data.name === "string" && typeof data.on === "boolean"
                        ? popout.setOnTop(data.name, data.on)
                        : Promise.reject(new Error("No window given"));
                break;
            default:
                answer = Promise.reject(new Error("Unknown pop-out operation"));
        }
        answer.then(
            (result) => widgetApi.transport.reply(ev.detail, { ...result }),
            (e: unknown) => {
                logger.warn("InterCom pop-out request failed", e);
                widgetApi.transport.reply(ev.detail, {
                    error: { message: e instanceof Error ? e.message : String(e) },
                });
            },
        );
    };
    widgetApi.on(`action:${POPOUT_ACTION}`, onAction);
    return () => widgetApi.off(`action:${POPOUT_ACTION}`, onAction);
}
