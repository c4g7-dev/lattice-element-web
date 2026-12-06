/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, describe, expect, it, vi } from "vitest";
import { type IClientWellKnown, type MatrixClient } from "matrix-js-sdk/src/matrix";

import { logger } from "matrix-js-sdk/src/logger";

import {
    findInviteService,
    forgetInviteServices,
    hasInviteService,
    invitesBaseUrl,
    isOwnInviteHost,
} from "./InviteDiscovery";
import {
    FakeInviteService,
    FakeNetwork,
    FOREIGN_BASE,
    HELPER,
    HOMESERVER_URL,
    INVITES_BASE,
    WELL_KNOWN,
} from "../../test/test-utils/lattice-invites";

function mkClient(
    wellKnown: IClientWellKnown | undefined,
    later?: Promise<IClientWellKnown>,
    homeserverUrl = HOMESERVER_URL,
): MatrixClient {
    return {
        getClientWellKnown: () => wellKnown,
        waitForClientWellKnown: vi.fn(() => later ?? Promise.reject(new Error("Client is not running"))),
        getHomeserverUrl: () => homeserverUrl,
        getUserId: () => "@alice:example.org",
    } as unknown as MatrixClient;
}

describe("InviteDiscovery", () => {
    afterEach(() => {
        forgetInviteServices();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("reads the service from the well-known the client fetched", async () => {
        expect(await invitesBaseUrl(mkClient(WELL_KNOWN))).toBe(INVITES_BASE);
        expect(hasInviteService(mkClient(WELL_KNOWN))).toBe(true);
    });

    it("finds no service where the server publishes none", async () => {
        const client = mkClient({ "m.homeserver": { base_url: "https://matrix.example.org" } });
        expect(await findInviteService(client)).toBeNull();
        expect(hasInviteService(client)).toBe(false);
    });

    it("waits for a well-known the client has not fetched yet", async () => {
        expect(await invitesBaseUrl(mkClient(undefined, Promise.resolve(WELL_KNOWN)))).toBe(INVITES_BASE);
        expect(await invitesBaseUrl(mkClient(undefined))).toBeUndefined();
    });

    it("gives up on a well-known that does not come", async () => {
        vi.useFakeTimers();
        const result = invitesBaseUrl(mkClient(undefined, new Promise(() => {})));
        await vi.advanceTimersByTimeAsync(5000);
        expect(await result).toBeUndefined();
    });

    it("asks the service for its helper account once", async () => {
        const service = new FakeInviteService();
        const client = mkClient(WELL_KNOWN);
        const first = await findInviteService(client, service.fetch);
        const second = await findInviteService(client, service.fetch);
        expect(first?.info?.bot_user_id).toBe(HELPER);
        expect(second?.info?.bot_user_id).toBe(HELPER);
        expect(service.requests.filter((r) => r.path === "/v1/info")).toHaveLength(1);
    });

    it.each([
        ["another host", FOREIGN_BASE],
        ["another port", "https://matrix.example.org:8448/_lattice/invites"],
        ["http rather than https", "http://localhost/_lattice/invites"],
    ])("takes a service at %s than the homeserver's as none, and asks it nothing", async (_what, baseUrl) => {
        const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
        const network = new FakeNetwork(new FakeInviteService(baseUrl));
        const client = mkClient({ ...WELL_KNOWN, "io.lattice.invites": { base_url: baseUrl } });
        expect(await findInviteService(client, network.fetch)).toBeNull();
        expect(await invitesBaseUrl(client)).toBeUndefined();
        expect(hasInviteService(client)).toBe(false);
        expect(network.sent).toEqual([]);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0][0])).toContain(baseUrl);
    });

    it("takes the service where the homeserver itself is served from elsewhere than its name", async () => {
        const client = mkClient(
            { "io.lattice.invites": { base_url: "https://lattice.example.net/_lattice/invites" } },
            undefined,
            "https://lattice.example.net",
        );
        expect(hasInviteService(client)).toBe(true);
    });

    it.each([
        ["the homeserver's host", "https://matrix.example.org/invite/Ab3dE9xY", true],
        ["the server part of the user's ID (@alice:example.org)", "https://example.org/invite/Ab3dE9xY", true],
        ["either, in capitals", "https://EXAMPLE.org/invite/Ab3dE9xY", true],
        ["another server", "https://lattice.example.net/invite/Ab3dE9xY", false],
        ["another subdomain of the user's server", "https://join.example.org/invite/Ab3dE9xY", false],
        ["the homeserver's host on another port", "https://matrix.example.org:8448/invite/Ab3dE9xY", false],
        ["a host that only starts like it", "https://example.org.example.net/invite/Ab3dE9xY", false],
    ])("a link on %s (%s) is the user's own: %s", (_what, link, own) => {
        expect(isOwnInviteHost(mkClient(WELL_KNOWN), link)).toBe(own);
    });

    it("comes without info where the service does not answer, and asks again next time", async () => {
        const service = new FakeInviteService().answer("GET", "/v1/info", "network-error");
        const client = mkClient(WELL_KNOWN);
        const handle = await findInviteService(client, service.fetch);
        expect(handle?.api.baseUrl).toBe(INVITES_BASE);
        expect(handle?.info).toBeUndefined();
        await findInviteService(client, service.fetch);
        expect(service.requests).toHaveLength(2);
    });
});
