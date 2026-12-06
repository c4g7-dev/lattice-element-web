/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { vi } from "vitest";
import { EventType, type IClientWellKnown, type IOpenIDToken, type Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

import { type FetchLike, type InviteLinkObject, InvitesApi } from "../../intercom/invites/InviteService";
import { type InviteServiceHandle } from "../../intercom/invites/InviteDiscovery";
import { RolesTestClient } from "./roles";

/** The made-up invite service of the tests: example.org, served from matrix.example.org. */
export const HOMESERVER_URL = "https://matrix.example.org";
export const INVITES_BASE = "https://matrix.example.org/_lattice/invites";
export const HELPER = "@lattice-invites:example.org";
export const WELL_KNOWN = {
    "m.homeserver": { base_url: HOMESERVER_URL },
    "io.lattice.invites": { base_url: INVITES_BASE },
};

/** The made-up session's Matrix access token. */
export const ACCESS_TOKEN = "syt_bWU_made_up_access_token";

/** Another server's made-up invite service, as an invite link from elsewhere leads to. */
export const FOREIGN_BASE = "https://lattice.example.net/_lattice/invites";

/** One request the fake service received. */
export interface FakeRequest {
    method: string;
    path: string;
    headers: Record<string, string>;
    body?: unknown;
}

function headersOf(init: RequestInit): Record<string, string> {
    return Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>));
}

/** What the fake service answers: a status and a JSON body (or text that is not JSON). */
export type FakeAnswer = { status: number; json?: unknown; text?: string } | "network-error";

type Route = (request: FakeRequest) => FakeAnswer | undefined;

/**
 * A stand-in for the invite service's HTTP API: no server, no network. Each route sees the
 * request and returns an answer, or undefined to let the next one try; unknown paths are 404.
 */
export class FakeInviteService {
    public readonly requests: FakeRequest[] = [];
    public links: InviteLinkObject[] = [];
    private routes: Route[] = [];
    private codes = 0;
    public now = 1_765_000_000_000;

    /** @param baseUrl - where it is served; matrix.example.org's service by default */
    public constructor(public readonly baseUrl: string = INVITES_BASE) {
        // The default behaviour of the service, as lattice_invites.py has it
        this.routes.push((r) => {
            if (r.method === "GET" && r.path === "/v1/info") {
                return {
                    status: 200,
                    json: { version: 1, bot_user_id: HELPER, link_base: "https://matrix.example.org/invite/" },
                };
            }
            const list = /^\/v1\/spaces\/([^/]+)\/links$/.exec(r.path);
            if (list && r.method === "GET") {
                const spaceId = decodeURIComponent(list[1]);
                return { status: 200, json: { links: this.links.filter((l) => l.space_id === spaceId) } };
            }
            if (list && r.method === "POST") {
                const body = r.body as { expires_in_s: number | null; max_uses: number | null };
                const code = "NewLink" + "ABCDEFGHJK"[this.codes++ % 10];
                const link: InviteLinkObject = {
                    code,
                    url: `https://matrix.example.org/invite/${code}`,
                    space_id: decodeURIComponent(list[1]),
                    created_by: "@me:example.org",
                    created_at: this.now,
                    expires_at: body.expires_in_s === null ? null : this.now + body.expires_in_s * 1000,
                    max_uses: body.max_uses,
                    uses: 0,
                };
                this.links.unshift(link);
                return { status: 201, json: link };
            }
            const one = /^\/v1\/links\/([^/]+)$/.exec(r.path);
            if (one && r.method === "DELETE") {
                const code = decodeURIComponent(one[1]);
                if (!this.links.some((l) => l.code === code)) {
                    return { status: 404, json: { errcode: "M_NOT_FOUND", error: "No such invite link" } };
                }
                this.links = this.links.filter((l) => l.code !== code);
                return { status: 200, json: {} };
            }
            return undefined;
        });
    }

    /** Answers a request before the default behaviour does. */
    public on(route: Route): this {
        this.routes.unshift(route);
        return this;
    }

    /** Answers every request to `method path` with `answer`. */
    public answer(method: string, path: string | RegExp, answer: FakeAnswer): this {
        return this.on((r) => {
            if (r.method !== method) return undefined;
            const match = typeof path === "string" ? r.path === path : path.test(r.path);
            return match ? answer : undefined;
        });
    }

    /** `fetch` for the service. */
    public readonly fetch = vi.fn<FetchLike>(async (url, init) => {
        if (!url.startsWith(this.baseUrl + "/")) throw new TypeError(`fake service: unexpected ${url}`);
        const request: FakeRequest = {
            method: init.method ?? "GET",
            path: url.slice(this.baseUrl.length),
            headers: headersOf(init),
            body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
        };
        this.requests.push(request);
        let answer: FakeAnswer | undefined;
        for (const route of this.routes) {
            answer = route(request);
            if (answer) break;
        }
        answer ??= { status: 404, json: { errcode: "M_NOT_FOUND", error: "No such endpoint" } };
        if (answer === "network-error") throw new TypeError("Failed to fetch");
        const text = answer.text ?? JSON.stringify(answer.json ?? {});
        return new Response(text, { status: answer.status, headers: { "Content-Type": "application/json" } });
    });
}

/** One request that went out on the fake network, wherever it went. */
export interface SentRequest {
    url: string;
    method: string;
    headers: Record<string, string>;
}

/**
 * Several made-up services on their hosts, with one log of every request sent to any of them or
 * anywhere else (which fails as no answer): what each host was given can be checked.
 */
export class FakeNetwork {
    public readonly sent: SentRequest[] = [];
    private readonly services: FakeInviteService[] = [];

    public constructor(...services: FakeInviteService[]) {
        this.services.push(...services);
    }

    public readonly fetch = vi.fn<FetchLike>(async (url, init) => {
        this.sent.push({ url, method: init.method ?? "GET", headers: headersOf(init) });
        const service = this.services.find((s) => url.startsWith(s.baseUrl + "/"));
        if (!service) throw new TypeError(`fake network: nothing at ${url}`);
        return service.fetch(url, init);
    });

    /** The hosts that were sent `Authorization: Bearer <token>`. */
    public hostsGiven(token: string): string[] {
        return [
            ...new Set(
                this.sent.filter((r) => r.headers.Authorization === `Bearer ${token}`).map((r) => new URL(r.url).host),
            ),
        ];
    }

    /** The requests that carried any Authorization. */
    public authorized(): SentRequest[] {
        return this.sent.filter((r) => r.headers.Authorization !== undefined);
    }
}

/** A link object of the made-up space. */
export function mkLink(overrides: Partial<InviteLinkObject> = {}): InviteLinkObject {
    const code = overrides.code ?? "Ab3dE9xY";
    return {
        code,
        url: `https://matrix.example.org/invite/${code}`,
        space_id: "!space:example.org",
        created_by: "@me:example.org",
        created_at: 1_765_000_000_000 - 3_600_000,
        expires_at: 1_765_000_000_000 - 3_600_000 + 7 * 86_400_000,
        max_uses: null,
        uses: 0,
        ...overrides,
    };
}

/**
 * The roles tests' client (real rooms and state) with what invite links use of the client:
 * inviting, kicking, power levels, addresses and joining, as fakes.
 */
export class InvitesTestClient extends RolesTestClient {
    public readonly invite = vi.fn(async (_roomId: string, _userId: string) => ({}));
    public readonly kick = vi.fn(async (_roomId: string, _userId: string) => ({}));
    public readonly createAlias = vi.fn(async (_alias: string, _roomId: string) => ({}));
    public readonly joinRoom = vi.fn(async (roomId: string, _opts?: object) => this.getRoom(roomId));
    public readonly getDomain = (): string => "example.org";
    public homeserverUrl = HOMESERVER_URL;
    public readonly getHomeserverUrl = (): string => this.homeserverUrl;
    public wellKnown: IClientWellKnown | undefined = WELL_KNOWN;
    public readonly getClientWellKnown = (): IClientWellKnown | undefined => this.wellKnown;
    public readonly waitForClientWellKnown = vi.fn(async (): Promise<IClientWellKnown> => {
        throw new Error("Client is not running");
    });
    /** The session's access token; whoami may change it, as a refresh would */
    public accessToken: string | null = ACCESS_TOKEN;
    public readonly getAccessToken = vi.fn((): string | null => this.accessToken);
    public readonly whoami = vi.fn(async () => ({ user_id: "@me:example.org" }));
    private openIdTokens = 0;
    /** Each call a new made-up OpenID token: openid-1, openid-2, … */
    public readonly getOpenIdToken = vi.fn(async (): Promise<IOpenIDToken> => ({
        access_token: `openid-${++this.openIdTokens}`,
        token_type: "Bearer",
        matrix_server_name: "example.org",
        expires_in: 3600,
    }));
    public readonly setPowerLevel = vi.fn(async (roomId: string, userId: string, level: number) => {
        const content = this.getRoom(roomId)!.currentState.getStateEvents(EventType.RoomPowerLevels, "")!.getContent();
        this.setState(roomId, EventType.RoomPowerLevels, { ...content, users: { ...content.users, [userId]: level } });
        return { event_id: "$pl" };
    });

    /** A space with a name, a join rule and power levels; the user is an admin unless `level` says otherwise. */
    public addSpace(
        roomId: string,
        {
            name = "Harbour Club",
            joinRule = "invite",
            level = 100,
            helper,
        }: {
            name?: string;
            joinRule?: string;
            level?: number;
            helper?: { membership: string; level?: number };
        } = {},
    ): Room {
        const room = this.addRoom(roomId, { space: true });
        this.setState(roomId, EventType.RoomName, { name });
        this.setState(roomId, EventType.RoomJoinRules, { join_rule: joinRule });
        this.setState(roomId, EventType.RoomPowerLevels, {
            users: { "@me:example.org": level, ...(helper?.level !== undefined ? { [HELPER]: helper.level } : {}) },
            invite: 50,
            kick: 50,
            state_default: 50,
        });
        if (helper) this.setHelper(roomId, helper.membership);
        room.recalculate();
        return room;
    }

    /** The helper account's membership in a room. */
    public setHelper(roomId: string, membership: string = KnownMembership.Join): void {
        this.setState(roomId, EventType.RoomMember, { membership, displayname: "Lattice invite links" }, HELPER);
    }
}

/** The handle of the fake service, as findInviteService gives it. */
export function fakeHandle(service: FakeInviteService): InviteServiceHandle {
    return {
        api: new InvitesApi(INVITES_BASE, service.fetch),
        info: { version: 1, bot_user_id: HELPER, link_base: "https://matrix.example.org/invite/" },
    };
}
