/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * The call's pop-out windows (see intercom.ts), kept above the other windows on the user's word
 * (Lattice 25). Only the windows the bundled call itself opened can be asked about, by the name it
 * opened them with: nothing else of this app's, and no other page's windows.
 */

import { app, type BrowserWindow, ipcMain, type IpcMainInvokeEvent, type WebFrameMain } from "electron";

import { isCallFrame } from "./intercom-share-capture.js";
import { POPOUT_FRAME_PREFIX } from "./intercom.js";
import { logDiagnostics } from "./intercom-diagnostics.js";

/** The IPC channel of the preload's `intercomPopout` calls. */
export const POPOUT_CHANNEL = "intercomPopout";

/**
 * Whether a window can be kept above the others here. Not on Wayland, where the app runs as a
 * Wayland client unless told to use X11: a Wayland window cannot put itself above others.
 */
export function canStayOnTop(
    platform: NodeJS.Platform = process.platform,
    sessionType: string | undefined = process.env.XDG_SESSION_TYPE,
    ozonePlatform: string = app.commandLine.getSwitchValue("ozone-platform"),
): boolean {
    if (platform !== "linux") return true;
    return sessionType !== "wayland" || ozonePlatform === "x11";
}

type PopoutWindow = Pick<BrowserWindow, "setAlwaysOnTop" | "isAlwaysOnTop" | "isDestroyed" | "once">;

/** The call's pop-out windows that are open, by the name the call opened each with. */
export class PopoutWindows {
    private readonly windows = new Map<string, PopoutWindow>();

    /**
     * Takes in a window that was just opened, if it is one of the call's pop-outs: named as one,
     * and opened by the bundled call's own frame in the main window.
     * @returns whether it was taken in
     */
    public add(
        window: PopoutWindow,
        frameName: string,
        opener: (Pick<WebFrameMain, "top"> & { url?: string }) | null | undefined,
        mainFrame: (Pick<WebFrameMain, "processId" | "routingId"> & { url?: string }) | undefined,
    ): boolean {
        if (!frameName.startsWith(POPOUT_FRAME_PREFIX) || !isCallFrame(opener, mainFrame)) return false;
        this.windows.set(frameName, window);
        window.once("closed", () => {
            if (this.windows.get(frameName) === window) this.windows.delete(frameName);
        });
        return true;
    }

    /**
     * Keeps the call's pop-out of that name above the other windows, or lets it go back among them.
     * @returns whether it is above them now; false where there is no such window of the call's
     */
    public setOnTop(name: unknown, on: unknown): boolean {
        if (typeof name !== "string" || typeof on !== "boolean") return false;
        const window = this.windows.get(name);
        if (window === undefined || window.isDestroyed()) return false;
        // Above normal windows, as a picture in picture is; not above the screen saver
        window.setAlwaysOnTop(on, "floating");
        return window.isAlwaysOnTop();
    }
}

/** The call's pop-out windows of this app, taken in as they are opened (webcontents-handler.ts). */
export const popoutWindows = new PopoutWindows();

type PopoutCommand = "caps" | "onTop";

/**
 * Answers the web app's pop-out calls. Only the main frame of the main window is answered: the call
 * reaches this through the web app, which passes on the bundled call's requests only.
 */
export function initPopouts(popouts: PopoutWindows = popoutWindows): void {
    const onTop = canStayOnTop();
    ipcMain.handle(POPOUT_CHANNEL, async (ev: IpcMainInvokeEvent, command: unknown, name?: unknown, on?: unknown) => {
        const mainFrame = global.mainWindow?.webContents.mainFrame;
        if (!mainFrame || ev.senderFrame !== mainFrame) throw new Error("Not allowed");
        switch (command as PopoutCommand) {
            case "caps":
                return { onTop };
            case "onTop": {
                const now = onTop && popouts.setOnTop(name, on);
                logDiagnostics("popout_on_top", { on: on === true, onTop: now });
                return { onTop: now };
            }
            default:
                throw new Error("Unknown pop-out command");
        }
    });
}
