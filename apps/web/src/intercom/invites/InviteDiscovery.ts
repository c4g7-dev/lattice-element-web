/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type IClientWellKnown, type MatrixClient } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import { parseInvitesBaseUrl } from "./InviteLinks";
import { type FetchLike, type InviteServiceInfo, InvitesApi } from "./InviteService";

/** How long to wait for the well-known when the client has not fetched it yet. */
const WELL_KNOWN_WAIT_MS = 5_000;

/** The invite service of the user's homeserver. */
export interface InviteServiceHandle {
    api: InvitesApi;
    /** Its helper account and link base; undefined when the service did not answer */
    info?: InviteServiceInfo;
}

/** `GET /v1/info` of each service, kept once it answered. */
const infos = new Map<string, InviteServiceInfo>();

/** Services already logged as refused, so that the log says it once. */
const refused = new Set<string>();

/** Whether two URLs have the same origin (scheme, host and port). */
export function isSameOrigin(a: string, b: string): boolean {
    try {
        return new URL(a).origin === new URL(b).origin;
    } catch {
        return false;
    }
}

/**
 * Whether a service may be given the user's access token: only one at the origin of the user's
 * homeserver (the base URL the client talks to), which already has the token.
 */
export function isOwnService(client: MatrixClient, baseUrl: string): boolean {
    return isSameOrigin(baseUrl, client.getHomeserverUrl());
}

/**
 * The service a well-known publishes, where it is the homeserver's own. One elsewhere is taken
 * as no service at all: managing links needs the access token, which only goes to the homeserver.
 */
function ownBaseUrl(client: MatrixClient, wellKnown: unknown): string | undefined {
    const baseUrl = parseInvitesBaseUrl(wellKnown);
    if (!baseUrl || isOwnService(client, baseUrl)) return baseUrl;
    if (!refused.has(baseUrl)) {
        refused.add(baseUrl);
        logger.warn(
            `Lattice invites: ignoring the invite service at ${baseUrl}: its origin is not the homeserver's ` +
                `(${client.getHomeserverUrl()}), and it would be given the access token`,
        );
    }
    return undefined;
}

/**
 * The base URL of the user's homeserver's invite service, from its `.well-known/matrix/client`
 * as the client fetched it (the same as the call budget's), waiting a little for it where the
 * client has not fetched it yet. Undefined where the server publishes none, or publishes one at
 * another origin than the homeserver's.
 */
export async function invitesBaseUrl(client: MatrixClient): Promise<string | undefined> {
    let wellKnown: IClientWellKnown | undefined = client.getClientWellKnown();
    if (!wellKnown) {
        try {
            wellKnown = await Promise.race([
                client.waitForClientWellKnown(),
                new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), WELL_KNOWN_WAIT_MS)),
            ]);
        } catch {
            // The client is not running, or does not look the well-known up: no service known
        }
    }
    return ownBaseUrl(client, wellKnown);
}

/** Synchronously, from what the client has already fetched: whether there is a service. */
export function hasInviteService(client: MatrixClient): boolean {
    return ownBaseUrl(client, client.getClientWellKnown()) !== undefined;
}

/**
 * Whether an invite link's host is the user's own server, as the Android app tells it: the host of
 * the homeserver's URL, or the server part of the user's ID (a link on example.org is the own
 * server's for `@alice:example.org`). The Join dialog names any other.
 */
export function isOwnInviteHost(client: MatrixClient, linkUrl: string): boolean {
    let host: string;
    let homeserverHost: string | undefined;
    try {
        host = new URL(linkUrl).host.toLowerCase();
    } catch {
        return false;
    }
    try {
        homeserverHost = new URL(client.getHomeserverUrl()).host.toLowerCase();
    } catch {
        homeserverHost = undefined;
    }
    const userServer = client.getUserId()?.split(":").slice(1).join(":").toLowerCase();
    return host === homeserverHost || (!!userServer && host === userServer);
}

/**
 * The user's homeserver's invite service, or null where it publishes none. The service's info is
 * asked for once; where it does not answer, the handle comes without it.
 */
export async function findInviteService(
    client: MatrixClient,
    fetchFn?: FetchLike,
): Promise<InviteServiceHandle | null> {
    const baseUrl = await invitesBaseUrl(client);
    if (!baseUrl) return null;
    const api = new InvitesApi(baseUrl, fetchFn);
    let info = infos.get(baseUrl);
    if (!info) {
        try {
            info = await api.info();
            infos.set(baseUrl, info);
        } catch (e) {
            logger.warn("Lattice invites: the invite service did not answer", e);
        }
    }
    return { api, info };
}

/**
 * Forgets what services said of themselves (tests).
 * @knipignore - exported for tests
 */
export function forgetInviteServices(): void {
    infos.clear();
    refused.clear();
}
