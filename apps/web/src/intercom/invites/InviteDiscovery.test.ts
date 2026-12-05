/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, describe, expect, it, vi } from "vitest";
import { type IClientWellKnown, type MatrixClient } from "matrix-js-sdk/src/matrix";

import { findInviteService, forgetInviteServices, hasInviteService, invitesBaseUrl } from "./InviteDiscovery";
import { FakeInviteService, HELPER, INVITES_BASE, WELL_KNOWN } from "../../test/test-utils/lattice-invites";

function mkClient(wellKnown: IClientWellKnown | undefined, later?: Promise<IClientWellKnown>): MatrixClient {
    return {
        getClientWellKnown: () => wellKnown,
        waitForClientWellKnown: vi.fn(() => later ?? Promise.reject(new Error("Client is not running"))),
    } as unknown as MatrixClient;
}

describe("InviteDiscovery", () => {
    afterEach(() => {
        forgetInviteServices();
        vi.useRealTimers();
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
