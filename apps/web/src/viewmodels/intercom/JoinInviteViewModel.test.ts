/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { MatrixError } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

import { type JoinInviteDeps, JoinInviteViewModel } from "./JoinInviteViewModel";
import {
    ACCESS_TOKEN,
    FakeInviteService,
    FakeNetwork,
    FOREIGN_BASE,
    INVITES_BASE,
    InvitesTestClient,
} from "../../test/test-utils/lattice-invites";
import { InvitesApi } from "../../intercom/invites/InviteService";
import { OpenIdTokenCache, withOpenId } from "../../intercom/invites/OpenIdTokens";
import { Action } from "../../dispatcher/actions";

const LINK = "https://matrix.example.org/invite/Ab3dE9xY";
const SPACE = "!space:example.org";
const AUTH = { accessToken: "openid-token", serverName: "example.org" };
const PREVIEW = {
    code: "Ab3dE9xY",
    space_id: SPACE,
    name: "Harbour Club",
    topic: "Boats, knots and the Saturday sail.",
    member_count: 12,
    expires_at: null,
};

describe("JoinInviteViewModel", () => {
    let client: InvitesTestClient;
    let service: FakeInviteService;
    let deps: JoinInviteDeps;
    let onFinished: Mock<() => void>;
    let vm: JoinInviteViewModel | undefined;

    const open = (initialValue?: string): JoinInviteViewModel => {
        vm = new JoinInviteViewModel({ client: client.asClient, initialValue, onFinished, deps });
        return vm;
    };

    beforeEach(() => {
        client = new InvitesTestClient();
        service = new FakeInviteService()
            .answer("GET", "/v1/links/Ab3dE9xY", { status: 200, json: PREVIEW })
            .answer("POST", "/v1/links/Ab3dE9xY/redeem", {
                status: 200,
                json: { space_id: SPACE, via: ["example.org", "example.net"] },
            });
        onFinished = vi.fn();
        deps = {
            apiFor: vi.fn((baseUrl: string) => new InvitesApi(baseUrl, service.fetch)),
            withAuth: (_client, baseUrl, call) => call({ ...AUTH, baseUrl }),
            viewRoom: vi.fn(),
            parseAddress: (text) =>
                text.startsWith("https://matrix.to/#/#harbour:example.org")
                    ? { roomIdOrAlias: "#harbour:example.org", viaServers: ["example.org"] }
                    : undefined,
            previewDelayMs: 0,
        };
    });

    afterEach(() => {
        vm?.dispose();
        vm = undefined;
    });

    it("previews the space of a link it is opened with", async () => {
        const model = open(LINK);
        expect(model.getSnapshot()).toMatchObject({ value: LINK, status: "loading" });
        await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
        expect(model.getSnapshot().preview).toEqual({
            name: "Harbour Club",
            topic: "Boats, knots and the Saturday sail.",
            memberCount: 12,
        });
        expect(deps.apiFor).toHaveBeenCalledWith(INVITES_BASE);
        expect(model.getSnapshot().fromHost).toBeUndefined();
    });

    it("shows no count where the service has none", async () => {
        service.answer("GET", "/v1/links/Ab3dE9xY", {
            status: 200,
            json: { ...PREVIEW, name: "#harbour:example.org", topic: null, member_count: null },
        });
        const model = open(LINK);
        await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
        expect(model.getSnapshot().preview).toEqual({ name: "#harbour:example.org", topic: null, memberCount: null });
    });

    it("redeems, joins through the servers the service names, and opens the space", async () => {
        const model = open(LINK);
        await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
        model.onJoin();
        await vi.waitFor(() => expect(onFinished).toHaveBeenCalled());
        const redeem = service.requests.find((r) => r.path.endsWith("/redeem"));
        expect(redeem?.headers.Authorization).toBe("Bearer openid-token");
        expect(client.joinRoom).toHaveBeenCalledWith(SPACE, { viaServers: ["example.org", "example.net"] });
        expect(deps.viewRoom).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, room_id: SPACE }),
        );
    });

    it("refuses the bare code and other text", () => {
        const model = open();
        expect(model.getSnapshot().status).toBe("empty");
        model.onValueChange("Ab3dE9xY");
        expect(model.getSnapshot().status).toBe("not_a_link");
        model.onValueChange("   ");
        expect(model.getSnapshot().status).toBe("empty");
        expect(service.requests).toHaveLength(0);
    });

    it("waits for typing to pause before looking the link up", async () => {
        vi.useFakeTimers();
        try {
            deps.previewDelayMs = 300;
            const model = open();
            model.onValueChange("https://matrix.example.org/invite/Ab3dE9x");
            model.onValueChange(LINK);
            expect(model.getSnapshot().status).toBe("loading");
            await vi.advanceTimersByTimeAsync(299);
            expect(service.requests).toHaveLength(0);
            await vi.advanceTimersByTimeAsync(1);
            await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
            expect(service.requests).toHaveLength(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it("drops the preview of a link that was replaced meanwhile", async () => {
        let release: () => void = () => {};
        service.on((r) =>
            r.path === "/v1/links/Kp7wQm2R"
                ? { status: 200, json: { ...PREVIEW, code: "Kp7wQm2R", name: "Old" } }
                : undefined,
        );
        const slow = new Promise<void>((resolve) => (release = resolve));
        const fetch = service.fetch.getMockImplementation()!;
        service.fetch.mockImplementationOnce(async (url, init) => {
            await slow;
            return fetch(url, init);
        });
        const model = open("https://matrix.example.org/invite/Kp7wQm2R");
        model.onValueChange(LINK);
        await vi.waitFor(() => expect(model.getSnapshot().preview?.name).toBe("Harbour Club"));
        release();
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(model.getSnapshot().preview?.name).toBe("Harbour Club");
    });

    it.each([
        [410, { errcode: "LATTICE_INVITE_INVALID", error: "expired", reason: "expired" }, "invalid"],
        [410, { errcode: "LATTICE_INVITE_INVALID", error: "unknown", reason: "unknown" }, "invalid"],
        [502, { errcode: "M_UNKNOWN", error: "Could not reach the homeserver" }, "unreachable"],
        [429, { errcode: "M_LIMIT_EXCEEDED", error: "Too many", retry_after_ms: 1 }, "rate_limited"],
    ])("says what is wrong with a preview of HTTP %s", async (status, json, kind) => {
        service.answer("GET", "/v1/links/Ab3dE9xY", { status, json });
        const model = open(LINK);
        await vi.waitFor(() => expect(model.getSnapshot().status).toBe("failed"));
        expect(model.getSnapshot().error).toBe(kind);
    });

    it("says the server can't be reached where nothing answers", async () => {
        service.answer("GET", "/v1/links/Ab3dE9xY", "network-error");
        const model = open(LINK);
        await vi.waitFor(() => expect(model.getSnapshot().error).toBe("unreachable"));
    });

    it("says the user is banned when the redeem is refused, and lets them try again", async () => {
        service.answer("POST", "/v1/links/Ab3dE9xY/redeem", {
            status: 403,
            json: { errcode: "M_FORBIDDEN", error: "user is banned" },
        });
        const model = open(LINK);
        await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
        model.onJoin();
        await vi.waitFor(() => expect(model.getSnapshot().status).toBe("failed"));
        expect(model.getSnapshot()).toMatchObject({ error: "banned", preview: { name: "Harbour Club" } });
        expect(client.joinRoom).not.toHaveBeenCalled();
        expect(onFinished).not.toHaveBeenCalled();
    });

    it("says the invite is for the server's own users where the service says so", async () => {
        service.answer("POST", "/v1/links/Ab3dE9xY/redeem", {
            status: 403,
            json: { errcode: "M_FORBIDDEN", error: "This server's invite links are for its own users only" },
        });
        const model = open(LINK);
        await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
        model.onJoin();
        await vi.waitFor(() => expect(model.getSnapshot().error).toBe("own_server_only"));
    });

    it("knows a ban from the space's membership", async () => {
        client.addRoom(SPACE, { space: true, joined: false }).updateMyMembership(KnownMembership.Ban);
        service.answer("POST", "/v1/links/Ab3dE9xY/redeem", {
            status: 403,
            json: { errcode: "M_FORBIDDEN", error: "This server's invite links are for its own users only" },
        });
        const model = open(LINK);
        await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
        model.onJoin();
        await vi.waitFor(() => expect(model.getSnapshot().error).toBe("banned"));
    });

    it("says the user is banned when the homeserver refuses the join", async () => {
        client.joinRoom.mockRejectedValueOnce(new MatrixError({ errcode: "M_FORBIDDEN", error: "banned" }, 403));
        const model = open(LINK);
        await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
        model.onJoin();
        await vi.waitFor(() => expect(model.getSnapshot().error).toBe("banned"));
        expect(onFinished).not.toHaveBeenCalled();
    });

    it("joins a matrix.to address the way Element joins an alias", () => {
        const model = open("https://matrix.to/#/#harbour:example.org?via=example.org");
        expect(model.getSnapshot()).toMatchObject({ status: "ready", address: "#harbour:example.org" });
        model.onJoin();
        expect(deps.viewRoom).toHaveBeenCalledWith(
            expect.objectContaining({
                action: Action.ViewRoom,
                room_alias: "#harbour:example.org",
                via_servers: ["example.org"],
                auto_join: true,
            }),
        );
        expect(onFinished).toHaveBeenCalled();
        expect(service.requests).toHaveLength(0);
    });

    describe("with the app's own OpenID tokens, and a link from another server", () => {
        const FOREIGN_LINK = "https://lattice.example.net/invite/Ab3dE9xY";
        let foreign: FakeInviteService;
        let network: FakeNetwork;

        beforeEach(() => {
            foreign = new FakeInviteService(FOREIGN_BASE)
                .answer("GET", "/v1/links/Ab3dE9xY", {
                    status: 200,
                    json: { ...PREVIEW, space_id: "!far:example.net" },
                })
                .answer("POST", "/v1/links/Ab3dE9xY/redeem", {
                    status: 200,
                    json: { space_id: "!far:example.net", via: ["example.net"] },
                });
            network = new FakeNetwork(service, foreign);
            const tokens = new OpenIdTokenCache();
            deps.apiFor = (baseUrl) => new InvitesApi(baseUrl, network.fetch);
            deps.withAuth = (c, baseUrl, call) => withOpenId(c, baseUrl, call, tokens);
        });

        it("names the other server, and sends it no token for the preview", async () => {
            const model = open(FOREIGN_LINK);
            expect(model.getSnapshot().fromHost).toBe("lattice.example.net");
            await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
            expect(network.sent.map((r) => new URL(r.url).host)).toEqual(["lattice.example.net"]);
            expect(network.authorized()).toEqual([]);
            expect(client.getOpenIdToken).not.toHaveBeenCalled();
            expect(client.getAccessToken).not.toHaveBeenCalled();
        });

        it("asks for an OpenID token only on Join, for that server alone, and never sends the access token", async () => {
            const model = open(FOREIGN_LINK);
            await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
            model.onJoin();
            await vi.waitFor(() => expect(onFinished).toHaveBeenCalled());
            expect(client.getOpenIdToken).toHaveBeenCalledTimes(1);
            expect(network.hostsGiven("openid-1")).toEqual(["lattice.example.net"]);
            expect(network.authorized().map((r) => r.url)).toEqual([`${FOREIGN_BASE}/v1/links/Ab3dE9xY/redeem`]);
            expect(client.joinRoom).toHaveBeenCalledWith("!far:example.net", { viaServers: ["example.net"] });

            // A link of the user's own server afterwards gets a token of its own
            model.onValueChange(LINK);
            await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
            model.onJoin();
            await vi.waitFor(() => expect(client.joinRoom).toHaveBeenCalledTimes(2));
            expect(network.hostsGiven("openid-1")).toEqual(["lattice.example.net"]);
            expect(network.hostsGiven("openid-2")).toEqual(["matrix.example.org"]);
            expect(network.hostsGiven(ACCESS_TOKEN)).toEqual([]);
            expect(client.getAccessToken).not.toHaveBeenCalled();
        });

        it("names no server for a link of the user's own", async () => {
            const model = open(LINK);
            await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
            expect(model.getSnapshot().fromHost).toBeUndefined();
            model.onValueChange(FOREIGN_LINK);
            expect(model.getSnapshot().fromHost).toBe("lattice.example.net");
            model.onValueChange("");
            expect(model.getSnapshot().fromHost).toBeUndefined();
        });
    });
});

describe("JoinInviteViewModel's reading of matrix.to", () => {
    it("reads an alias and a room ID with their servers", () => {
        const vm = new JoinInviteViewModel({
            client: new InvitesTestClient().asClient,
            initialValue: "https://matrix.to/#/!room:example.org?via=example.net",
            onFinished: vi.fn(),
        });
        expect(vm.getSnapshot()).toMatchObject({ status: "ready", address: "!room:example.org" });
        vm.onValueChange("https://example.org/#/#harbour:example.org");
        expect(vm.getSnapshot().status).toBe("not_a_link");
        vm.dispose();
    });
});
