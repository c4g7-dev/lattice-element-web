/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * The API of Lattice Server's invite service, version 1 (see the server's lattice_invites.py):
 * JSON in and out, errors as `{"errcode", "error"}` with an HTTP status. The calls that manage a
 * space's links (create, list, revoke) carry the user's Matrix access token, and are only ever made
 * to the invite service of the user's own homeserver (see withAccessToken). Redeeming carries an
 * OpenID token of the user's homeserver, which is all a service of another server can check, and
 * which can at most get its own user invited.
 *
 * Every token is bound to the base URL of the one service it is for, and an InvitesApi refuses to
 * send a token bound to any other, before a request goes out.
 */

/** A link as the service returns it. Times in milliseconds; null where there is no limit. */
export interface InviteLinkObject {
    code: string;
    url: string;
    space_id: string;
    created_by: string;
    created_at: number;
    expires_at: number | null;
    max_uses: number | null;
    uses: number;
}

/** What anyone may see of a link's space. */
export interface InvitePreview {
    code: string;
    space_id: string;
    /** The space's name, or its address where it has none */
    name: string | null;
    topic: string | null;
    /** Its members besides the helper account; null where the service could not read them */
    member_count: number | null;
    expires_at: number | null;
}

/** What redeeming a link gives: the space to join, and the servers to join it through. */
export interface RedeemResult {
    space_id: string;
    via: string[];
}

/** `GET /v1/info`. */
export interface InviteServiceInfo {
    version: number;
    bot_user_id: string;
    link_base: string;
}

/** An OpenID token of the user's homeserver, for redeeming at the service a link belongs to. */
export interface OpenIdAuth {
    accessToken: string;
    serverName: string;
    /** The base URL of the one service it may be sent to */
    baseUrl: string;
}

/**
 * The user's Matrix access token, for managing links at the user's own homeserver's service. A
 * field of its own name, so that neither kind of token can be passed where the other belongs.
 */
export interface AccessTokenAuth {
    matrixAccessToken: string;
    /** The base URL of the one service it may be sent to: the homeserver's own */
    baseUrl: string;
}

/** The service answered with an error, did not answer (status 0), or answered not as itself. */
export class InviteServiceError extends Error {
    public constructor(
        /** The HTTP status; 0 when there was no answer */
        public readonly status: number,
        /** The service's `errcode`, where it gave one */
        public readonly errcode?: string,
        /** For `LATTICE_INVITE_INVALID`: expired, used_up, revoked or unknown */
        public readonly reason?: string,
        /** For `M_LIMIT_EXCEEDED` */
        public readonly retryAfterMs?: number,
        message?: string,
    ) {
        super(message ?? `invite service: HTTP ${status}${errcode ? " " + errcode : ""}`);
        this.name = "InviteServiceError";
    }
}

/** `fetch`, or a stand-in for it in tests. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** How long a call may take before it counts as no answer. */
const TIMEOUT_MS = 20_000;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLinkObject(value: unknown): value is InviteLinkObject {
    return (
        isRecord(value) &&
        typeof value.code === "string" &&
        typeof value.url === "string" &&
        typeof value.space_id === "string" &&
        typeof value.created_by === "string" &&
        typeof value.created_at === "number" &&
        (value.expires_at === null || typeof value.expires_at === "number") &&
        (value.max_uses === null || typeof value.max_uses === "number") &&
        typeof value.uses === "number"
    );
}

/** An answer that is not what Lattice Server sends: the host is something else. */
function notTheService(status: number): InviteServiceError {
    return new InviteServiceError(status === 200 ? 502 : status, "LATTICE_NOT_A_SERVICE");
}

/** The invite service at one base URL, e.g. `https://matrix.example.org/_lattice/invites`. */
export class InvitesApi {
    public constructor(
        public readonly baseUrl: string,
        private readonly fetchFn: FetchLike = (url, init) => fetch(url, init),
    ) {}

    /** The service's version, its helper account and where its links point. */
    public async info(): Promise<InviteServiceInfo> {
        const data = await this.request("GET", "/v1/info");
        if (typeof data.bot_user_id !== "string" || typeof data.link_base !== "string") throw notTheService(200);
        return { version: Number(data.version), bot_user_id: data.bot_user_id, link_base: data.link_base };
    }

    /** Makes a link for a space. */
    public async createLink(
        spaceId: string,
        auth: AccessTokenAuth,
        settings: { expiresInS: number | null; maxUses: number | null },
    ): Promise<InviteLinkObject> {
        const data = await this.request("POST", `/v1/spaces/${encodeURIComponent(spaceId)}/links`, {
            headers: this.accessTokenHeaders(auth),
            body: { expires_in_s: settings.expiresInS, max_uses: settings.maxUses },
        });
        if (!isLinkObject(data)) throw notTheService(200);
        return data;
    }

    /** The space's active links, newest first. */
    public async listLinks(spaceId: string, auth: AccessTokenAuth): Promise<InviteLinkObject[]> {
        const data = await this.request("GET", `/v1/spaces/${encodeURIComponent(spaceId)}/links`, {
            headers: this.accessTokenHeaders(auth),
        });
        if (!Array.isArray(data.links)) throw notTheService(200);
        return data.links.filter(isLinkObject);
    }

    /** Revokes a link. */
    public async revokeLink(code: string, auth: AccessTokenAuth): Promise<void> {
        await this.request("DELETE", `/v1/links/${encodeURIComponent(code)}`, {
            headers: this.accessTokenHeaders(auth),
        });
    }

    /** What a link leads to; anyone may ask. */
    public async preview(code: string): Promise<InvitePreview> {
        const data = await this.request("GET", `/v1/links/${encodeURIComponent(code)}`);
        if (typeof data.space_id !== "string") throw notTheService(200);
        const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
        return {
            code: typeof data.code === "string" ? data.code : code,
            space_id: data.space_id,
            name: text(data.name),
            topic: text(data.topic),
            member_count: typeof data.member_count === "number" ? data.member_count : null,
            expires_at: typeof data.expires_at === "number" ? data.expires_at : null,
        };
    }

    /** Has the helper account invite the user to the link's space. */
    public async redeem(code: string, auth: OpenIdAuth): Promise<RedeemResult> {
        const data = await this.request("POST", `/v1/links/${encodeURIComponent(code)}/redeem`, {
            headers: this.openIdHeaders(auth),
            body: {},
        });
        if (typeof data.space_id !== "string") throw notTheService(200);
        const via = Array.isArray(data.via) ? data.via.filter((s): s is string => typeof s === "string") : [];
        return { space_id: data.space_id, via };
    }

    /** Refuses a token bound to another service; nothing has been sent when it does. */
    private checkBound(auth: { baseUrl: string }): void {
        if (auth.baseUrl === this.baseUrl) return;
        throw new InviteServiceError(
            0,
            "LATTICE_TOKEN_NOT_FOR_SERVICE",
            undefined,
            undefined,
            `a token for ${auth.baseUrl} is not sent to ${this.baseUrl}`,
        );
    }

    private openIdHeaders(auth: OpenIdAuth): Record<string, string> {
        this.checkBound(auth);
        return { "Authorization": `Bearer ${auth.accessToken}`, "X-Matrix-Server-Name": auth.serverName };
    }

    private accessTokenHeaders(auth: AccessTokenAuth): Record<string, string> {
        this.checkBound(auth);
        return { Authorization: `Bearer ${auth.matrixAccessToken}` };
    }

    private async request(
        method: string,
        path: string,
        { headers: authHeaders, body }: { headers?: Record<string, string>; body?: object } = {},
    ): Promise<Record<string, unknown>> {
        const headers: Record<string, string> = { Accept: "application/json", ...authHeaders };
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        let response: Response;
        try {
            response = await this.fetchFn(this.baseUrl + path, {
                method,
                headers,
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: controller.signal,
                // The service needs no cookies, and must not be sent any
                credentials: "omit",
            });
        } catch (e) {
            throw new InviteServiceError(0, undefined, undefined, undefined, String(e));
        } finally {
            clearTimeout(timer);
        }
        let data: unknown;
        try {
            data = await response.json();
        } catch {
            data = undefined;
        }
        if (!response.ok) {
            if (!isRecord(data) || typeof data.errcode !== "string") throw notTheService(response.status);
            throw new InviteServiceError(
                response.status,
                data.errcode,
                typeof data.reason === "string" ? data.reason : undefined,
                typeof data.retry_after_ms === "number" ? data.retry_after_ms : undefined,
                typeof data.error === "string" ? data.error : undefined,
            );
        }
        if (!isRecord(data)) throw notTheService(response.status);
        return data;
    }
}
