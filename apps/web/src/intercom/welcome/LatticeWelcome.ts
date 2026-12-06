/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { EventType, type Room } from "matrix-js-sdk/src/matrix";

/**
 * Lattice's welcome screen, v1: what a space shows its new members, a description and up to five
 * channels to start in. Lattice for Android reads the same event, so the format here must not
 * drift from the spec (spec-welcome.md):
 *
 *  - `io.lattice.welcome`, state key `""`, in a space:
 *    `{ "enabled": true, "description": "…", "channels": [{ room_id, title, emoji? }, …] }`.
 *
 * Lengths are counted in characters as people see them in code points, so that an emoji is one
 * character however many UTF-16 units it takes.
 */

/** The event that holds the welcome screen of a space. */
export const WELCOME_EVENT_TYPE = "io.lattice.welcome";

/** The longest description, after trimming; a longer one is cut and ends in "…". */
export const MAX_DESCRIPTION_LENGTH = 300;
/** A reader keeps no more than this many valid channels. */
export const MAX_WELCOME_CHANNELS = 5;
/** The longest title of a channel, after trimming. */
export const MAX_TITLE_LENGTH = 40;
/** The longest emoji of a channel, after trimming. */
export const MAX_EMOJI_LENGTH = 8;

/** One channel to start in, as read from the event. */
export interface WelcomeChannel {
    /** Starts with "!" */
    roomId: string;
    /** Trimmed, 1–40 characters */
    title: string;
    /** Trimmed, 1–8 characters, or undefined for none (a "#" or a speaker is drawn instead) */
    emoji?: string;
    /** The entry as it was in the event, fields this app does not know included */
    raw: Record<string, unknown>;
}

/** What `io.lattice.welcome` says, read. */
export interface LatticeWelcome {
    /** Only `true` in the event turns the welcome screen on */
    enabled: boolean;
    /** Trimmed and cut at 300 characters, or undefined for none; plain text, line breaks kept */
    description?: string;
    /** The first five valid channels, each room once, in their order */
    channels: WelcomeChannel[];
}

/** What `io.lattice.welcome` holds; its fields and anything else a writer has to keep. */
export interface LatticeWelcomeContent {
    enabled?: unknown;
    description?: unknown;
    channels?: unknown;
    [key: string]: unknown;
}

/** The welcome screen of a space as it is shown: only the channels that are children of the space. */
export interface WelcomeToShow {
    description?: string;
    channels: WelcomeChannel[];
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** How many characters `text` has, an emoji or any other code point counting as one. */
export function characterCount(text: string): number {
    return Array.from(text).length;
}

/**
 * The description as it is shown and written: trimmed, and cut at {@link MAX_DESCRIPTION_LENGTH}
 * characters (the last of them "…") where it is longer. Undefined where there is none.
 */
export function cleanDescription(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined;
    const text = value.trim();
    if (text.length === 0) return undefined;
    const characters = Array.from(text);
    if (characters.length <= MAX_DESCRIPTION_LENGTH) return text;
    return characters.slice(0, MAX_DESCRIPTION_LENGTH - 1).join("") + "…";
}

/** The title of a channel as it is shown and written, or null where it breaks the rules. */
export function cleanTitle(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const title = value.trim();
    const length = characterCount(title);
    return length >= 1 && length <= MAX_TITLE_LENGTH ? title : null;
}

/**
 * The emoji of a channel as it is shown and written, or undefined where there is none or it is
 * not one (more than 8 characters, or not a string): the channel is kept, with a "#" or a speaker.
 */
export function cleanEmoji(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined;
    const emoji = value.trim();
    const length = characterCount(emoji);
    return length >= 1 && length <= MAX_EMOJI_LENGTH ? emoji : undefined;
}

/** Whether `value` can be the ID of a channel: a string that starts with "!". */
export function isRoomId(value: unknown): value is string {
    return typeof value === "string" && value.length > 1 && value.startsWith("!");
}

/** Reads one entry of `channels`, or returns null for one without a room ID or a valid title. */
export function parseWelcomeChannel(entry: unknown): WelcomeChannel | null {
    if (!isObject(entry) || !isRoomId(entry.room_id)) return null;
    const title = cleanTitle(entry.title);
    if (title === null) return null;
    return { roomId: entry.room_id, title, emoji: cleanEmoji(entry.emoji), raw: entry };
}

/**
 * Reads the content of `io.lattice.welcome`. A missing or invalid content is a welcome screen that
 * is off and empty. Of `channels`, entries that break the rules are dropped, the first entry for a
 * room wins, and the first {@link MAX_WELCOME_CHANNELS} valid ones are kept.
 */
export function parseWelcome(content: unknown): LatticeWelcome {
    if (!isObject(content)) return { enabled: false, channels: [] };
    const channels: WelcomeChannel[] = [];
    if (Array.isArray(content.channels)) {
        const seen = new Set<string>();
        for (const entry of content.channels) {
            if (channels.length >= MAX_WELCOME_CHANNELS) break;
            const channel = parseWelcomeChannel(entry);
            if (!channel || seen.has(channel.roomId)) continue;
            seen.add(channel.roomId);
            channels.push(channel);
        }
    }
    return { enabled: content.enabled === true, description: cleanDescription(content.description), channels };
}

/** The welcome screen of a space as the server last sent it. */
export function readWelcome(space: Room): LatticeWelcome {
    return parseWelcome(space.currentState.getStateEvents(WELCOME_EVENT_TYPE, "")?.getContent());
}

/**
 * The servers to join a child of a space through: the `via` of the space's `m.space.child` for
 * it, or null where the room is not a child of the space (no such event, or an empty `via`).
 */
export function childVia(space: Room, roomId: string): string[] | null {
    const content = space.currentState.getStateEvents(EventType.SpaceChild, roomId)?.getContent();
    if (!isObject(content) || !Array.isArray(content.via)) return null;
    const via = content.via.filter((server): server is string => typeof server === "string" && server.length > 0);
    return via.length > 0 ? via : null;
}

/** The rooms that are children of a space (an `m.space.child` with a non-empty `via`), in no order. */
export function childRoomIds(space: Room): string[] {
    return space.currentState
        .getStateEvents(EventType.SpaceChild)
        .map((event) => event.getStateKey())
        .filter((roomId): roomId is string => !!roomId && childVia(space, roomId) !== null);
}

/** The channels of `channels` whose rooms are children of the space, in their order. */
export function channelsInSpace(space: Room, channels: readonly WelcomeChannel[]): WelcomeChannel[] {
    return channels.filter((channel) => childVia(space, channel.roomId) !== null);
}

/**
 * What a welcome screen shows, or null where it shows nothing: it is not enabled, or it has no
 * description and none of its channels is a child of the space.
 * @param welcome - what to show, the space's own by default (the editor passes unsaved values)
 * @param ignoreEnabled - whether to show it although it is off, as the editor's preview does
 */
export function welcomeToShow(
    space: Room,
    welcome: LatticeWelcome = readWelcome(space),
    ignoreEnabled = false,
): WelcomeToShow | null {
    if (!welcome.enabled && !ignoreEnabled) return null;
    const channels = channelsInSpace(space, welcome.channels);
    if (!welcome.description && channels.length === 0) return null;
    return { description: welcome.description, channels };
}

/**
 * Whether a space has a welcome screen to show, for its menu's "Welcome screen". Never fails: a
 * space that cannot be looked at has none.
 */
export function hasWelcomeToShow(space: Room): boolean {
    try {
        return welcomeToShow(space) !== null;
    } catch {
        return false;
    }
}

/**
 * The entry of `channels` for a channel: the entry it was read from, with the fields this app does
 * not know kept, and its own fields as they are now (no `emoji` for a channel without one).
 */
export function welcomeChannelEntry(channel: WelcomeChannel): Record<string, unknown> {
    const entry: Record<string, unknown> = { ...channel.raw, room_id: channel.roomId, title: channel.title };
    if (channel.emoji) entry.emoji = channel.emoji;
    else delete entry.emoji;
    return entry;
}

/**
 * The content of `io.lattice.welcome` for `welcome`, keeping the fields of the previous content
 * that this app does not know. Entries the reader dropped are not written again; a welcome screen
 * without a description is written without `description`.
 */
export function welcomeContent(previous: unknown, welcome: LatticeWelcome): LatticeWelcomeContent {
    const content: LatticeWelcomeContent = { ...(isObject(previous) ? previous : {}) };
    content.enabled = welcome.enabled;
    const description = cleanDescription(welcome.description);
    if (description) content.description = description;
    else delete content.description;
    content.channels = welcome.channels.slice(0, MAX_WELCOME_CHANNELS).map(welcomeChannelEntry);
    return content;
}
