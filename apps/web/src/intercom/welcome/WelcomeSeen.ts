/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";

/**
 * Which spaces' welcome screens an account has seen, in its account data, so that a space
 * welcomed on one device is not welcomed again on another (spec-welcome.md):
 *
 *  - `io.lattice.welcome_seen`: `{ "spaces": { "!space:example.org": 1764950000000 } }`, the time
 *    in ms. A reader treats a missing or invalid content as `{}`; a writer adds its keys and keeps
 *    every other key. Leaving a space removes nothing.
 */

/** The account data that says which welcome screens were seen. */
export const WELCOME_SEEN_EVENT_TYPE = "io.lattice.welcome_seen";

/** What `io.lattice.welcome_seen` holds; `spaces` and anything else a writer has to keep. */
export interface WelcomeSeenContent {
    spaces?: unknown;
    [key: string]: unknown;
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The spaces of a content and when they were seen; a missing or invalid content has none. */
export function parseWelcomeSeen(content: unknown): Map<string, number> {
    const seen = new Map<string, number>();
    if (!isObject(content) || !isObject(content.spaces)) return seen;
    for (const [spaceId, time] of Object.entries(content.spaces)) {
        if (typeof time === "number" && Number.isFinite(time)) seen.set(spaceId, time);
    }
    return seen;
}

/**
 * The content with `spaceIds` seen at `time`. Every other key is kept, at the top and in
 * `spaces`, even those this app cannot read; a space seen before keeps its first time.
 */
export function withSpacesSeen(previous: unknown, spaceIds: Iterable<string>, time: number): WelcomeSeenContent {
    const content: WelcomeSeenContent = { ...(isObject(previous) ? previous : {}) };
    const spaces: Record<string, unknown> = { ...(isObject(content.spaces) ? content.spaces : {}) };
    const already = parseWelcomeSeen(content);
    for (const spaceId of spaceIds) {
        if (!already.has(spaceId)) spaces[spaceId] = time;
    }
    content.spaces = spaces;
    return content;
}

/** The content of `io.lattice.welcome_seen` as the server last sent it, if there is one. */
export function currentWelcomeSeen(client: MatrixClient): unknown {
    return client.getAccountData(WELCOME_SEEN_EVENT_TYPE)?.getContent();
}

/** Whether the account has seen the welcome screen of a space. */
export function hasSeenWelcome(client: MatrixClient, spaceId: string): boolean {
    return parseWelcomeSeen(currentWelcomeSeen(client)).has(spaceId);
}

/**
 * Notes that the account has seen the welcome screens of `spaceIds`, reading the account data at
 * the last moment and keeping what is in it. Nothing is sent where they all are in it already.
 */
export async function markWelcomeSeen(
    client: MatrixClient,
    spaceIds: Iterable<string>,
    time: number = Date.now(),
): Promise<void> {
    const previous = currentWelcomeSeen(client);
    const already = parseWelcomeSeen(previous);
    const unseen = [...spaceIds].filter((spaceId) => !already.has(spaceId));
    if (unseen.length === 0) return;
    await client.setAccountData(WELCOME_SEEN_EVENT_TYPE, withSpacesSeen(previous, unseen, time));
}
