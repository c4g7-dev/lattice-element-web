/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { beforeEach, describe, expect, it } from "vitest";

import { InvitesApi, InviteServiceError } from "./InviteService";
import {
    FakeInviteService,
    FakeNetwork,
    FOREIGN_BASE,
    HELPER,
    INVITES_BASE,
    mkLink,
} from "../../test/test-utils/lattice-invites";

const OPENID = { accessToken: "openid-token", serverName: "example.org", baseUrl: INVITES_BASE };
const TOKEN = { matrixAccessToken: "access-token", baseUrl: INVITES_BASE };
const SPACE = "!space:example.org";

describe("InvitesApi", () => {
    let service: FakeInviteService;
    let api: InvitesApi;

    beforeEach(() => {
        service = new FakeInviteService();
        api = new InvitesApi(INVITES_BASE, service.fetch);
    });

    it("reads the service's info without a token", async () => {
        expect(await api.info()).toEqual({
            version: 1,
            bot_user_id: HELPER,
            link_base: "https://matrix.example.org/invite/",
        });
        expect(service.requests[0].headers.Authorization).toBeUndefined();
    });

    it("makes a link with the session's access token, and nothing else of the user's", async () => {
        const link = await api.createLink(SPACE, TOKEN, { expiresInS: 604800, maxUses: null });
        const request = service.requests[0];
        expect(request).toMatchObject({
            method: "POST",
            path: "/v1/spaces/!space%3Aexample.org/links",
            body: { expires_in_s: 604800, max_uses: null },
        });
        expect(request.headers.Authorization).toBe("Bearer access-token");
        expect(request.headers["X-Matrix-Server-Name"]).toBeUndefined();
        expect(request.headers["Content-Type"]).toBe("application/json");
        expect(link.space_id).toBe(SPACE);
        expect(link.expires_at).toBe(service.now + 604800 * 1000);
    });

    it("lists a space's links, leaving out entries that are not links", async () => {
        service.answer("GET", /\/links$/, { status: 200, json: { links: [mkLink(), { code: 5 }] } });
        expect(await api.listLinks(SPACE, TOKEN)).toEqual([mkLink()]);
        expect(service.requests[0].headers).toMatchObject({ Authorization: "Bearer access-token" });
        expect(service.requests[0].headers["X-Matrix-Server-Name"]).toBeUndefined();
    });

    it("revokes a link", async () => {
        service.links = [mkLink()];
        await api.revokeLink("Ab3dE9xY", TOKEN);
        expect(service.requests[0]).toMatchObject({
            method: "DELETE",
            path: "/v1/links/Ab3dE9xY",
            headers: { Authorization: "Bearer access-token" },
        });
        expect(service.links).toEqual([]);
    });

    it("reads a preview, with no count where the service has none", async () => {
        service.answer("GET", "/v1/links/Ab3dE9xY", {
            status: 200,
            json: {
                code: "Ab3dE9xY",
                space_id: SPACE,
                name: "Harbour Club",
                topic: "",
                member_count: null,
                expires_at: null,
            },
        });
        expect(await api.preview("Ab3dE9xY")).toEqual({
            code: "Ab3dE9xY",
            space_id: SPACE,
            name: "Harbour Club",
            topic: null,
            member_count: null,
            expires_at: null,
        });
    });

    it("redeems a link with the OpenID token and the user's server", async () => {
        service.answer("POST", "/v1/links/Ab3dE9xY/redeem", {
            status: 200,
            json: { space_id: SPACE, via: ["example.org", "example.net"] },
        });
        expect(await api.redeem("Ab3dE9xY", OPENID)).toEqual({ space_id: SPACE, via: ["example.org", "example.net"] });
        expect(service.requests[0].headers.Authorization).toBe("Bearer openid-token");
        expect(service.requests[0].headers["X-Matrix-Server-Name"]).toBe("example.org");
    });

    describe("refuses a token bound to another service, before anything is sent", () => {
        let network: FakeNetwork;
        let foreignApi: InvitesApi;

        beforeEach(() => {
            network = new FakeNetwork(service, new FakeInviteService(FOREIGN_BASE));
            foreignApi = new InvitesApi(FOREIGN_BASE, network.fetch);
        });

        it.each([
            ["create", () => foreignApi.createLink(SPACE, TOKEN, { expiresInS: 3600, maxUses: null })],
            ["list", () => foreignApi.listLinks(SPACE, TOKEN)],
            ["revoke", () => foreignApi.revokeLink("Ab3dE9xY", TOKEN)],
            ["redeem", () => foreignApi.redeem("Ab3dE9xY", OPENID)],
        ])("%s", async (_what, call) => {
            await expect(call()).rejects.toMatchObject({ status: 0, errcode: "LATTICE_TOKEN_NOT_FOR_SERVICE" });
            expect(network.sent).toEqual([]);
        });

        it("and the service's own base URL is the only one taken, not one that merely starts like it", async () => {
            const longer = new InvitesApi(INVITES_BASE + "-other", network.fetch);
            await expect(longer.listLinks(SPACE, TOKEN)).rejects.toMatchObject({ status: 0 });
            expect(network.sent).toEqual([]);
        });
    });

    it("previews a link without any token", async () => {
        service.answer("GET", "/v1/links/Ab3dE9xY", { status: 200, json: { code: "Ab3dE9xY", space_id: SPACE } });
        await api.preview("Ab3dE9xY");
        expect(service.requests[0].headers.Authorization).toBeUndefined();
        expect(service.requests[0].headers["X-Matrix-Server-Name"]).toBeUndefined();
    });

    it("throws the service's error with its reason", async () => {
        service.answer("GET", "/v1/links/Ab3dE9xY", {
            status: 410,
            json: { errcode: "LATTICE_INVITE_INVALID", error: "This invite has expired", reason: "expired" },
        });
        const error = await api.preview("Ab3dE9xY").catch((e) => e);
        expect(error).toBeInstanceOf(InviteServiceError);
        expect(error).toMatchObject({ status: 410, errcode: "LATTICE_INVITE_INVALID", reason: "expired" });
    });

    it("throws how long to wait after too many tries", async () => {
        service.answer("POST", "/v1/links/Ab3dE9xY/redeem", {
            status: 429,
            json: { errcode: "M_LIMIT_EXCEEDED", error: "Too many requests", retry_after_ms: 4000 },
        });
        await expect(api.redeem("Ab3dE9xY", OPENID)).rejects.toMatchObject({ status: 429, retryAfterMs: 4000 });
    });

    it("throws status 0 when there is no answer", async () => {
        service.answer("GET", "/v1/info", "network-error");
        await expect(api.info()).rejects.toMatchObject({ status: 0 });
    });

    it("tells an answer that is not the service's from the service's errors", async () => {
        service.answer("GET", "/v1/links/Ab3dE9xY", { status: 404, text: "<html>Not found</html>" });
        await expect(api.preview("Ab3dE9xY")).rejects.toMatchObject({ status: 404, errcode: "LATTICE_NOT_A_SERVICE" });
        service.answer("GET", "/v1/info", { status: 200, json: { hello: "world" } });
        await expect(api.info()).rejects.toMatchObject({ errcode: "LATTICE_NOT_A_SERVICE" });
        service.answer("GET", "/v1/links/Kp7wQm2R", { status: 502, text: "Bad Gateway" });
        await expect(api.preview("Kp7wQm2R")).rejects.toMatchObject({ status: 502 });
    });
});
