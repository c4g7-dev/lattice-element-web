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
    auth: OpenIdAuth;
    /** When it stops being used */
    useUntil: number;
}

/**
 * OpenID tokens of the user's homeserver (`POST /_matrix/client/v3/user/{userId}/openid/request_token`)
 * for redeeming invite links, one for each service: a token handed to one service is never handed
 * to another, since a service could replay it (OpenID tokens name no audience). Each is used until
 * a minute before it expires. They are asked for only when the user pressed Join.
 */
export class OpenIdTokenCache {
    private readonly entries = new Map<string, Entry>();
    private readonly pending = new Map<string, Promise<OpenIdAuth>>();

    public constructor(private readonly now: () => number = Date.now) {}

    /** A token for the service at `baseUrl` that is good for at least another minute. */
    public get(client: MatrixClient, baseUrl: string): Promise<OpenIdAuth> {
        const key = keyOf(client, baseUrl);
        const entry = this.entries.get(key);
        if (entry && this.now() < entry.useUntil) return Promise.resolve(entry.auth);
        const pending = this.pending.get(key);
        if (pending) return pending;
        const requestedAt = this.now();
        const promise = client
            .getOpenIdToken()
            .then((token) => {
                const auth = { accessToken: token.access_token, serverName: token.matrix_server_name, baseUrl };
                const lifetimeMs = (Number(token.expires_in) || 0) * 1000;
                this.entries.set(key, { auth, useUntil: requestedAt + lifetimeMs - MARGIN_MS });
                return auth;
            })
            .finally(() => {
                if (this.pending.get(key) === promise) this.pending.delete(key);
            });
        this.pending.set(key, promise);
        return promise;
    }

    /** Forgets the token of one service, e.g. when it no longer takes it. */
    public clear(client: MatrixClient, baseUrl: string): void {
        this.entries.delete(keyOf(client, baseUrl));
    }
}

function keyOf(client: MatrixClient, baseUrl: string): string {
    return `${client.getSafeUserId()} ${baseUrl}`;
}

/** The tokens of this app. */
export const openIdTokens = new OpenIdTokenCache();

/**
 * Calls the service at `baseUrl` with its token; when it answers 401 (the token is no longer
 * good, e.g. the homeserver forgot it), once more with a new one.
 */
export async function withOpenId<T>(
    client: MatrixClient,
    baseUrl: string,
    call: (auth: OpenIdAuth) => Promise<T>,
    tokens: OpenIdTokenCache = openIdTokens,
): Promise<T> {
    try {
        return await call(await tokens.get(client, baseUrl));
    } catch (e) {
        if (!(e instanceof InviteServiceError) || e.status !== 401) throw e;
        tokens.clear(client, baseUrl);
        return call(await tokens.get(client, baseUrl));
    }
}
