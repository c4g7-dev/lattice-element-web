/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import { InviteServiceError, type OpenIdAuth } from "./InviteService";

/** A token is not used in its last minute, so that it does not run out on the way. */
const MARGIN_MS = 60_000;

interface Entry {
    userId: string;
    auth: OpenIdAuth;
    /** When it stops being used */
    useUntil: number;
}

/**
 * OpenID tokens of the user's homeserver for the invite service
 * (`POST /_matrix/client/v3/user/{userId}/openid/request_token`), each used until a minute
 * before it expires, so that the service (which remembers a token it has checked) is not made
 * to check a new one for every call.
 */
export class OpenIdTokenCache {
    private entry?: Entry;
    private pending?: { userId: string; promise: Promise<OpenIdAuth> };

    public constructor(private readonly now: () => number = Date.now) {}

    /** A token that is good for at least another minute. */
    public get(client: MatrixClient): Promise<OpenIdAuth> {
        const userId = client.getSafeUserId();
        if (this.entry?.userId === userId && this.now() < this.entry.useUntil) return Promise.resolve(this.entry.auth);
        if (this.pending?.userId === userId) return this.pending.promise;
        const requestedAt = this.now();
        const promise = client
            .getOpenIdToken()
            .then((token) => {
                const auth = { accessToken: token.access_token, serverName: token.matrix_server_name };
                const lifetimeMs = (Number(token.expires_in) || 0) * 1000;
                this.entry = { userId, auth, useUntil: requestedAt + lifetimeMs - MARGIN_MS };
                return auth;
            })
            .finally(() => {
                if (this.pending?.promise === promise) this.pending = undefined;
            });
        this.pending = { userId, promise };
        return promise;
    }

    /** Forgets the token, e.g. when the service no longer takes it. */
    public clear(): void {
        this.entry = undefined;
    }
}

/** The tokens of this app. */
export const openIdTokens = new OpenIdTokenCache();

/**
 * Calls the service with a token; when it answers 401 (the token is no longer good, e.g. the
 * homeserver forgot it), once more with a new one.
 */
export async function withOpenId<T>(
    client: MatrixClient,
    call: (auth: OpenIdAuth) => Promise<T>,
    tokens: OpenIdTokenCache = openIdTokens,
): Promise<T> {
    try {
        return await call(await tokens.get(client));
    } catch (e) {
        if (!(e instanceof InviteServiceError) || e.status !== 401) throw e;
        tokens.clear();
        return call(await tokens.get(client));
    }
}
