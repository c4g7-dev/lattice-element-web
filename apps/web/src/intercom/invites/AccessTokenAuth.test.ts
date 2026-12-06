/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { beforeEach, describe, expect, it } from "vitest";

import { withAccessToken } from "./AccessTokenAuth";
import { type AccessTokenAuth, InvitesApi } from "./InviteService";
import { inviteErrorKind } from "./InviteErrors";
import {
    ACCESS_TOKEN,
    FakeInviteService,
    FakeNetwork,
    FOREIGN_BASE,
    INVITES_BASE,
    InvitesTestClient,
} from "../../test/test-utils/lattice-invites";

const SPACE = "!space:example.org";

describe("withAccessToken", () => {
    let client: InvitesTestClient;
    let own: FakeInviteService;
    let network: FakeNetwork;

    beforeEach(() => {
        client = new InvitesTestClient();
        own = new FakeInviteService();
        network = new FakeNetwork(own, new FakeInviteService(FOREIGN_BASE));
    });

    it("lists links at the homeserver's own service with the session's access token", async () => {
        const api = new InvitesApi(INVITES_BASE, network.fetch);
        let given: AccessTokenAuth | undefined;
        await withAccessToken(client.asClient, api, (auth) => {
            given = auth;
            return api.listLinks(SPACE, auth);
        });
        expect(given).toEqual({ matrixAccessToken: ACCESS_TOKEN, baseUrl: INVITES_BASE });
        expect(network.sent).toHaveLength(1);
        expect(network.sent[0].headers.Authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
        expect(network.sent[0].headers["X-Matrix-Server-Name"]).toBeUndefined();
        expect(client.getOpenIdToken).not.toHaveBeenCalled();
    });

    it.each([
        ["another host", FOREIGN_BASE],
        ["another port", "https://matrix.example.org:8448/_lattice/invites"],
        ["http rather than https", "http://matrix.example.org/_lattice/invites"],
        ["a host that only starts like it", "https://matrix.example.org.example.net/_lattice/invites"],
    ])("sends nothing to a service at %s", async (_what, baseUrl) => {
        const api = new InvitesApi(baseUrl, network.fetch);
        const error = await withAccessToken(client.asClient, api, (auth) =>
            api.createLink(SPACE, auth, { expiresInS: 604800, maxUses: null }),
        ).catch((e: unknown) => e);
        expect(inviteErrorKind(error, "create")).toBe("unreachable");
        expect(network.sent).toEqual([]);
        expect(client.getAccessToken).not.toHaveBeenCalled();
    });

    it("binds the token to the own service, so another API refuses it before sending", async () => {
        const api = new InvitesApi(INVITES_BASE, network.fetch);
        const foreignApi = new InvitesApi(FOREIGN_BASE, network.fetch);
        await expect(
            withAccessToken(client.asClient, api, (auth) => foreignApi.listLinks(SPACE, auth)),
        ).rejects.toMatchObject({ errcode: "LATTICE_TOKEN_NOT_FOR_SERVICE" });
        expect(network.sent).toEqual([]);
    });

    it("renews a token the service no longer takes once, and tries once more", async () => {
        let refused = false;
        own.on((r) => {
            if (r.method !== "GET" || refused) return undefined;
            refused = true;
            return { status: 401, json: { errcode: "M_UNKNOWN_TOKEN", error: "Unknown access token" } };
        });
        client.whoami.mockImplementationOnce(async () => {
            client.accessToken = "syt_bWU_refreshed_access_token";
            return { user_id: "@me:example.org" };
        });
        const api = new InvitesApi(INVITES_BASE, network.fetch);
        expect(await withAccessToken(client.asClient, api, (auth) => api.listLinks(SPACE, auth))).toEqual([]);
        expect(client.whoami).toHaveBeenCalledTimes(1);
        expect(network.sent.map((r) => r.headers.Authorization)).toEqual([
            `Bearer ${ACCESS_TOKEN}`,
            "Bearer syt_bWU_refreshed_access_token",
        ]);
    });

    it("tries only once more", async () => {
        own.answer("GET", `/v1/spaces/${encodeURIComponent(SPACE)}/links`, {
            status: 401,
            json: { errcode: "M_UNKNOWN_TOKEN", error: "Unknown access token" },
        });
        const api = new InvitesApi(INVITES_BASE, network.fetch);
        const error = await withAccessToken(client.asClient, api, (auth) => api.listLinks(SPACE, auth)).catch(
            (e: unknown) => e,
        );
        expect(network.sent).toHaveLength(2);
        expect(inviteErrorKind(error, "list")).toBe("unreachable");
    });

    it("passes other errors on without trying again", async () => {
        own.answer("DELETE", "/v1/links/Ab3dE9xY", {
            status: 403,
            json: { errcode: "M_FORBIDDEN", error: "Not allowed" },
        });
        const api = new InvitesApi(INVITES_BASE, network.fetch);
        await expect(
            withAccessToken(client.asClient, api, (auth) => api.revokeLink("Ab3dE9xY", auth)),
        ).rejects.toMatchObject({ status: 403 });
        expect(network.sent).toHaveLength(1);
        expect(client.whoami).not.toHaveBeenCalled();
    });

    it("sends nothing without a session token", async () => {
        client.accessToken = null;
        const api = new InvitesApi(INVITES_BASE, network.fetch);
        await expect(withAccessToken(client.asClient, api, (auth) => api.listLinks(SPACE, auth))).rejects.toMatchObject(
            { status: 401 },
        );
        expect(network.sent).toEqual([]);
    });
});
