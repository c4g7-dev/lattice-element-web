/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import { type AccessTokenAuth, type InvitesApi, InviteServiceError } from "./InviteService";
import { isOwnService } from "./InviteDiscovery";

/** The session's access token, bound to the one service it is for, or a 401 where there is none. */
function accessToken(client: MatrixClient, baseUrl: string): AccessTokenAuth {
    const token = client.getAccessToken();
    if (!token) throw new InviteServiceError(401, "M_MISSING_TOKEN");
    return { matrixAccessToken: token, baseUrl };
}

/**
 * Calls the user's own homeserver's invite service with the session's access token, which the
 * service checks with `/account/whoami` against its homeserver. Creating, listing and revoking
 * links go this way, never with an OpenID token.
 *
 * The token goes nowhere else: a service at any other origin than the homeserver's is refused
 * before anything is sent, and the token is bound to this service's base URL, so the API refuses
 * to send it to any other. On a 401 (`M_UNKNOWN_TOKEN`: the token may have run out), the token is
 * renewed once (an authenticated call to the homeserver has the client refresh it where it can)
 * and the call is made once more.
 */
export async function withAccessToken<T>(
    client: MatrixClient,
    api: InvitesApi,
    call: (auth: AccessTokenAuth) => Promise<T>,
): Promise<T> {
    if (!isOwnService(client, api.baseUrl)) {
        throw new InviteServiceError(
            0,
            "LATTICE_NOT_A_SERVICE",
            undefined,
            undefined,
            `not the homeserver's own invite service: ${api.baseUrl}`,
        );
    }
    try {
        return await call(accessToken(client, api.baseUrl));
    } catch (e) {
        if (!(e instanceof InviteServiceError) || e.status !== 401) throw e;
        try {
            await client.whoami();
        } catch {
            // The homeserver does not take the token either: the second call says so
        }
        return call(accessToken(client, api.baseUrl));
    }
}
