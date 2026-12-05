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

/**
 * The base URL of the user's homeserver's invite service, from its `.well-known/matrix/client`
 * as the client fetched it (the same as the call budget's), waiting a little for it where the
 * client has not fetched it yet. Undefined where the server publishes none.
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
    return parseInvitesBaseUrl(wellKnown);
}

/** Synchronously, from what the client has already fetched: whether there is a service. */
export function hasInviteService(client: MatrixClient): boolean {
    return parseInvitesBaseUrl(client.getClientWellKnown()) !== undefined;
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

/** Forgets what services said of themselves (tests). */
export function forgetInviteServices(): void {
    infos.clear();
}
