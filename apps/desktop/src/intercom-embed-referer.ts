/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * The Referer of YouTube's player in the app.
 *
 * YouTube's embedded player wants the page that embeds it to name itself in the HTTP `Referer` of
 * the player's request (its "API client identity"); without one it shows "Error 153" instead of the
 * video. A web page sends its address, but the app's page is `vector://vector`, which is no web
 * address (and Element's page asks for no referrer at all). YouTube's guidance for desktop apps is
 * to add the header themselves: `https://` and the app's ID, the same in every version.
 *
 * So the request of YouTube's player frame (from youtube-nocookie.com, the only one Lattice loads)
 * gets `Referer: https://<app ID>/` when it has no web Referer of its own. No other request is
 * touched: not the player's own requests, which name the player, nor any other site's.
 */

import { getBuildConfig } from "./build-config.js";

/** The hosts of YouTube's player without cookies, which Lattice's link cards play from. */
export const YOUTUBE_PLAYER_HOSTS: ReadonlySet<string> = new Set(["www.youtube-nocookie.com", "youtube-nocookie.com"]);

/** The Referer the app names itself with: `https://` and its ID, e.g. `https://chat.intercom.desktop/`. */
export function youTubeEmbedReferer(appId: string = getBuildConfig().appId): string {
    return `https://${appId}/`;
}

/** What `onBeforeSendHeaders` is told of a request, as far as this needs it. */
export interface EmbedRequestDetails {
    url: string;
    resourceType?: string;
    requestHeaders: Record<string, string>;
}

/** Whether a Referer is a web address, which YouTube can take as the embedding page's. */
function isWebReferer(value: string): boolean {
    return /^https?:\/\//i.test(value.trim());
}

/**
 * The headers to send for a request: with the app's Referer added if it is the request of
 * YouTube's player frame (`https://www.youtube-nocookie.com/embed/…`) without a web Referer.
 *
 * @returns the new headers, or undefined to send the request as it is
 */
export function withYouTubeEmbedReferer(
    details: EmbedRequestDetails,
    appId?: string,
): Record<string, string> | undefined {
    if (details.resourceType !== "subFrame") return undefined;
    let url: URL;
    try {
        url = new URL(details.url);
    } catch {
        return undefined;
    }
    if (url.protocol !== "https:" || !YOUTUBE_PLAYER_HOSTS.has(url.hostname) || !url.pathname.startsWith("/embed/")) {
        return undefined;
    }
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(details.requestHeaders)) {
        if (name.toLowerCase() !== "referer") {
            headers[name] = value;
        } else if (isWebReferer(value)) {
            return undefined;
        }
    }
    headers["Referer"] = youTubeEmbedReferer(appId);
    return headers;
}
