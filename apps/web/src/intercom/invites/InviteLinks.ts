/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type Room } from "matrix-js-sdk/src/matrix";
import { type InviteRemainingTime } from "@element-hq/web-shared-components";

import { type InviteLinkObject } from "./InviteService";

/** The key of `.well-known/matrix/client` Lattice Server publishes its invite service under. */
export const INVITES_WELL_KNOWN_KEY = "io.lattice.invites";

/** The characters of an invite code (no 0, O, 1, l or I), and its length. */
const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789]{8}$/;

/** Where the invite page lives on a host, and where the API does. */
const PAGE_PATH = "/invite/";
const API_PATH = "/_lattice/invites";

/** Hosts whose /invite/ links are other services' (Discord's codes can look like ours). */
const FOREIGN_INVITE_HOSTS = ["discord.com", "discord.gg", "discordapp.com"];

/** How long a new link lasts and how often it can be used; null is never and no limit. */
export interface InviteLinkSettings {
    expiresInS: number | null;
    maxUses: number | null;
}

/** What the dialog makes the first time: 7 days, no limit. */
export const DEFAULT_LINK_SETTINGS: InviteLinkSettings = { expiresInS: 604800, maxUses: null };

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * The base URL of the invite service a `.well-known/matrix/client` publishes:
 * `"io.lattice.invites": { "base_url": "https://matrix.example.org/_lattice/invites" }`, without
 * a trailing slash. https only (http for a server on this computer, to test with).
 */
export function parseInvitesBaseUrl(wellKnown: unknown): string | undefined {
    if (typeof wellKnown !== "object" || wellKnown === null) return undefined;
    const entry = (wellKnown as Record<string, unknown>)[INVITES_WELL_KNOWN_KEY];
    if (typeof entry !== "object" || entry === null) return undefined;
    const baseUrl = (entry as Record<string, unknown>).base_url;
    if (typeof baseUrl !== "string") return undefined;
    let url: URL;
    try {
        url = new URL(baseUrl);
    } catch {
        return undefined;
    }
    if (!isAllowedScheme(url)) return undefined;
    return url.href.replace(/\/+$/, "");
}

function isAllowedScheme(url: URL): boolean {
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
}

/** An invite link, read. */
export interface ParsedInviteLink {
    /** The link as the service makes it: `https://<host>/invite/<code>` */
    url: string;
    code: string;
    /** The invite service it belongs to: `https://<host>/_lattice/invites` */
    baseUrl: string;
}

/**
 * Reads an invite link: `https://<host>/invite/<code>`, with or without the scheme, a trailing
 * slash, a query or a fragment. The bare code is not enough: the host says which server's link
 * it is. Undefined for anything else.
 */
export function parseInviteLink(text: string): ParsedInviteLink | undefined {
    let value = text.trim();
    if (!value) return undefined;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = "https://" + value;
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return undefined;
    }
    if (!isAllowedScheme(url) || url.username || url.password) return undefined;
    // A server's name has a dot (or is an IP address); "harbour/invite/…" is not a link
    if (!/[.:]/.test(url.hostname) && url.hostname !== "localhost") return undefined;
    if (!url.pathname.startsWith(PAGE_PATH)) return undefined;
    const code = url.pathname.slice(PAGE_PATH.length).replace(/\/$/, "");
    if (!CODE_RE.test(code)) return undefined;
    return {
        url: `${url.protocol}//${url.host}${PAGE_PATH}${code}`,
        code,
        baseUrl: `${url.protocol}//${url.host}${API_PATH}`,
    };
}

/**
 * Whether a link in a message is a Lattice invite link the app should open itself: one that
 * reads as one, on a host that is not a known other service's.
 */
export function isLatticeInviteLink(href: string): boolean {
    const parsed = parseInviteLink(href);
    if (!parsed || !/^https?:\/\//i.test(href.trim())) return false;
    const host = new URL(parsed.url).hostname.toLowerCase();
    return !FOREIGN_INVITE_HOSTS.some((foreign) => host === foreign || host.endsWith("." + foreign));
}

/** The settings a link was made with, read back from it. */
export function settingsOfLink(link: InviteLinkObject): InviteLinkSettings {
    return {
        expiresInS: link.expires_at === null ? null : Math.round((link.expires_at - link.created_at) / 1000),
        maxUses: link.max_uses,
    };
}

function sameSettings(a: InviteLinkSettings, b: InviteLinkSettings): boolean {
    return a.expiresInS === b.expiresInS && a.maxUses === b.maxUses;
}

/** Whether a link can still be used. */
export function isActive(link: InviteLinkObject, now: number): boolean {
    if (link.expires_at !== null && link.expires_at <= now) return false;
    return link.max_uses === null || link.uses < link.max_uses;
}

/**
 * The link to show rather than making another: the newest active one the user made with the
 * same settings, so that opening the dialog twice does not make two links. One that has used
 * more than half of its time is passed over, so that a link that is about to expire is not
 * handed out.
 * @param links - the space's active links, newest first, as the service lists them
 */
export function pickReusableLink(
    links: InviteLinkObject[],
    userId: string,
    settings: InviteLinkSettings,
    now: number,
): InviteLinkObject | undefined {
    return links.find((link) => {
        if (link.created_by !== userId || !isActive(link, now)) return false;
        if (!sameSettings(settingsOfLink(link), settings)) return false;
        if (link.expires_at === null) return true;
        return link.expires_at - now >= (link.expires_at - link.created_at) / 2;
    });
}

/**
 * The time left until `expiresAt`, in its largest whole unit: days from 23½ hours, hours from
 * 59½ minutes, minutes below that (at least 1). Null for a link that never expires.
 */
export function remainingTime(expiresAt: number | null, now: number): InviteRemainingTime | null {
    if (expiresAt === null) return null;
    const left = Math.max(0, expiresAt - now);
    if (left >= DAY_MS - HOUR_MS / 2) return { unit: "days", count: Math.max(1, Math.round(left / DAY_MS)) };
    if (left >= HOUR_MS - MINUTE_MS / 2) return { unit: "hours", count: Math.max(1, Math.round(left / HOUR_MS)) };
    return { unit: "minutes", count: Math.max(1, Math.round(left / MINUTE_MS)) };
}

/**
 * The address link of a space: `https://matrix.to/#/<#alias:server>` for its main address (or
 * another of its addresses); undefined without one.
 */
export function addressLinkOf(room: Room): string | undefined {
    const alias = room.getCanonicalAlias() ?? room.getAltAliases()[0];
    return alias ? `https://matrix.to/#/${alias}` : undefined;
}

/** Where the settings of the last link the user made are kept. */
const SETTINGS_KEY = "lattice_invite_link_settings";

function isChoice(value: unknown, choices: readonly number[]): value is number | null {
    return value === null || (typeof value === "number" && choices.includes(value));
}

/** The settings of the last link the user made ("Edit invite link"), or 7 days and no limit. */
export function loadLinkSettings(
    storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage,
): InviteLinkSettings {
    try {
        const stored = JSON.parse(storage?.getItem(SETTINGS_KEY) ?? "null");
        if (
            isChoice(stored?.expiresInS, [1800, 3600, 21600, 43200, 86400, 604800]) &&
            isChoice(stored?.maxUses, [1, 5, 10, 25, 50, 100])
        ) {
            return { expiresInS: stored.expiresInS, maxUses: stored.maxUses };
        }
    } catch {
        // Not JSON: the default
    }
    return DEFAULT_LINK_SETTINGS;
}

/** Keeps the settings of the link the user just made, for the next time. */
export function saveLinkSettings(
    settings: InviteLinkSettings,
    storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage,
): void {
    try {
        storage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
        // Storage full or not allowed: the next dialog starts from the default
    }
}

/** A localpart for a new address from a space's name, as space creation makes one. */
export function localpartFromName(name: string): string {
    return name
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "-")
        .replace(/[^a-z0-9_-]+/gi, "");
}
