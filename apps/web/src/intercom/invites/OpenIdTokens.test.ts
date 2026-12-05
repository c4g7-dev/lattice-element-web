/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";
import { type IOpenIDToken, type MatrixClient } from "matrix-js-sdk/src/matrix";

import { OpenIdTokenCache, withOpenId } from "./OpenIdTokens";
import { InviteServiceError } from "./InviteService";

function mkClient(userId = "@ada:example.org"): MatrixClient & { getOpenIdToken: ReturnType<typeof vi.fn> } {
    let n = 0;
    return {
        getSafeUserId: () => userId,
        getOpenIdToken: vi.fn(async (): Promise<IOpenIDToken> => ({
            access_token: `token-${++n}`,
            token_type: "Bearer",
            matrix_server_name: "example.org",
            expires_in: 3600,
        })),
    } as unknown as MatrixClient & { getOpenIdToken: ReturnType<typeof vi.fn> };
}

describe("OpenIdTokenCache", () => {
    it("uses a token until a minute before it expires", async () => {
        let now = 1_000_000;
        const cache = new OpenIdTokenCache(() => now);
        const client = mkClient();

        expect(await cache.get(client)).toEqual({ accessToken: "token-1", serverName: "example.org" });
        now += 3600_000 - 60_001;
        expect((await cache.get(client)).accessToken).toBe("token-1");
        now += 1;
        expect((await cache.get(client)).accessToken).toBe("token-2");
        expect(client.getOpenIdToken).toHaveBeenCalledTimes(2);
    });

    it("asks once for calls at the same time", async () => {
        const cache = new OpenIdTokenCache(() => 0);
        const client = mkClient();
        const [a, b] = await Promise.all([cache.get(client), cache.get(client)]);
        expect(a).toEqual(b);
        expect(client.getOpenIdToken).toHaveBeenCalledTimes(1);
    });

    it("does not give one user's token to another", async () => {
        const cache = new OpenIdTokenCache(() => 0);
        await cache.get(mkClient("@ada:example.org"));
        const other = mkClient("@grace:example.org");
        await cache.get(other);
        expect(other.getOpenIdToken).toHaveBeenCalledTimes(1);
    });

    it("asks again after a failure", async () => {
        const cache = new OpenIdTokenCache(() => 0);
        const client = mkClient();
        client.getOpenIdToken.mockRejectedValueOnce(new Error("offline"));
        await expect(cache.get(client)).rejects.toThrow("offline");
        expect((await cache.get(client)).accessToken).toBe("token-1");
    });
});

describe("withOpenId", () => {
    it("tries once more with a new token when the service no longer takes the old one", async () => {
        const cache = new OpenIdTokenCache(() => 0);
        const client = mkClient();
        const call = vi
            .fn()
            .mockRejectedValueOnce(new InviteServiceError(401, "M_UNAUTHORIZED"))
            .mockResolvedValueOnce("ok");
        expect(await withOpenId(client, call, cache)).toBe("ok");
        expect(call.mock.calls.map(([auth]) => auth.accessToken)).toEqual(["token-1", "token-2"]);
    });

    it("passes other errors on", async () => {
        const cache = new OpenIdTokenCache(() => 0);
        const call = vi.fn().mockRejectedValue(new InviteServiceError(410, "LATTICE_INVITE_INVALID"));
        await expect(withOpenId(mkClient(), call, cache)).rejects.toMatchObject({ status: 410 });
        expect(call).toHaveBeenCalledTimes(1);
    });
});
