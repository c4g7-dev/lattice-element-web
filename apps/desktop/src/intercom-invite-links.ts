/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * Lattice's invite links on the desktop: `lattice://invite?url=<https://<host>/invite/<code>>`,
 * which the invite's web page opens with "Open in Lattice".
 *
 * The scheme is registered beside the old `intercom` one (see protocol.ts and intercom/build.json):
 * electron-builder's `protocols` (CFBundleURLTypes on macOS, the MimeType of the .desktop file on
 * Linux) and `app.setAsDefaultProtocolClient` (the registry on Windows, xdg-settings on Linux).
 * The link reaches a running app as `second-instance` (Windows, Linux) or `open-url` (macOS), and
 * an app it starts in its command line (or `open-url` before the window is there, on macOS).
 *
 * The link is kept here until the web app takes it: it is told that there is one (the IPC
 * channel `latticeInvite`) and takes it once the user is signed in (`invoke("latticeInvite")`),
 * then opens "Join with an invite link" with it. Nothing else of the URL is used, and the page is
 * never navigated: an invite link must not reload the app.
 */

import { ipcMain } from "electron";

/** The URL scheme of invite links. */
export const INVITE_SCHEME = "lattice";

/** The IPC channel: main → web "there is a link", web → main (invoke) "give it to me". */
export const INVITE_CHANNEL = "latticeInvite";

/** An invite code: 8 characters without 0, O, 1, l or I. */
const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789]{8}$/;

/** Whether a command line argument or URL is of the invite scheme. */
export function isInviteDeepLink(arg: unknown): arg is string {
    return typeof arg === "string" && arg.toLowerCase().startsWith(`${INVITE_SCHEME}:`);
}

/**
 * The invite link in `lattice://invite?url=…`, as `https://<host>/invite/<code>`; undefined for
 * anything else (another action, no URL, a URL that is not an invite link).
 */
export function parseInviteDeepLink(deepLink: string): string | undefined {
    let url: URL;
    try {
        url = new URL(deepLink);
    } catch {
        return undefined;
    }
    if (url.protocol !== `${INVITE_SCHEME}:`) return undefined;
    // lattice://invite?url=… has the action as its host; lattice:invite?url=… as its path
    const action = (url.host || url.pathname.replace(/^\/+/, "")).replace(/\/+$/, "").toLowerCase();
    if (action !== "invite") return undefined;
    const target = url.searchParams.get("url");
    if (!target) return undefined;
    let link: URL;
    try {
        link = new URL(target);
    } catch {
        return undefined;
    }
    if (link.protocol !== "https:" || link.username || link.password) return undefined;
    const match = /^\/invite\/([^/]+)\/?$/.exec(link.pathname);
    if (!match || !CODE_RE.test(match[1])) return undefined;
    return `https://${link.host}/invite/${match[1]}`;
}

let pending: string | undefined;

/** Brings the main window to the front, where there is one. */
function reveal(): void {
    const window = global.mainWindow;
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
}

/**
 * Keeps the invite link of a `lattice://` URL for the web app and tells it there is one.
 * @returns whether it was an invite link
 */
export function offerInviteDeepLink(deepLink: string): boolean {
    const link = parseInviteDeepLink(deepLink);
    if (!link) {
        console.log("Ignoring a lattice: link that is not an invite link");
        return false;
    }
    pending = link;
    // A page that is still loading, or not signed in, asks for it itself once the user is
    global.mainWindow?.webContents.send(INVITE_CHANNEL);
    reveal();
    return true;
}

/** The kept link, once; null when there is none. */
export function takeInviteDeepLink(): string | null {
    const link = pending ?? null;
    pending = undefined;
    return link;
}

/** Lets the web app take the kept link. */
export function registerInviteDeepLinkIpc(): void {
    ipcMain.handle(INVITE_CHANNEL, () => takeInviteDeepLink());
}
