/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";
import { MatrixError } from "matrix-js-sdk/src/matrix";

import { inviteErrorKind } from "./InviteErrors";
import { InviteServiceError } from "./InviteService";
import { HelperTimeoutError } from "./HelperAccount";

const err = (status: number, errcode?: string, message?: string): InviteServiceError =>
    new InviteServiceError(status, errcode, undefined, undefined, message);

describe("inviteErrorKind", () => {
    it.each(["expired", "used_up", "revoked", "unknown"])("calls a link that is %s invalid", (reason) => {
        const error = new InviteServiceError(410, "LATTICE_INVITE_INVALID", reason);
        expect(inviteErrorKind(error, "preview")).toBe("invalid");
        expect(inviteErrorKind(error, "redeem")).toBe("invalid");
    });

    it("says to wait after too many tries", () => {
        expect(inviteErrorKind(err(429, "M_LIMIT_EXCEEDED"), "redeem")).toBe("rate_limited");
        expect(inviteErrorKind(err(429, "M_LIMIT_EXCEEDED"), "create")).toBe("rate_limited");
    });

    it("says the server can't be reached for no answer, 502, other 5xx, 401 and answers not the service's", () => {
        expect(inviteErrorKind(err(0), "preview")).toBe("unreachable");
        expect(inviteErrorKind(err(502, "M_UNKNOWN"), "redeem")).toBe("unreachable");
        expect(inviteErrorKind(err(500, "M_UNKNOWN"), "create")).toBe("unreachable");
        expect(inviteErrorKind(err(401, "M_UNAUTHORIZED"), "redeem")).toBe("unreachable");
        expect(inviteErrorKind(err(404, "LATTICE_NOT_A_SERVICE"), "preview")).toBe("unreachable");
    });

    it("reads a refused redeem as a ban, unless the service takes its own users only", () => {
        expect(inviteErrorKind(err(403, "M_FORBIDDEN", "You are banned from this room"), "redeem")).toBe("banned");
        expect(inviteErrorKind(err(403, "M_FORBIDDEN"), "redeem", { isBanned: () => true })).toBe("banned");
        expect(
            inviteErrorKind(err(403, "M_FORBIDDEN", "This server's invite links are for its own users only"), "redeem"),
        ).toBe("own_server_only");
    });

    it("reads a refusal of anything else as not allowed", () => {
        expect(inviteErrorKind(err(403, "M_FORBIDDEN"), "create")).toBe("forbidden");
        expect(inviteErrorKind(err(403, "M_FORBIDDEN"), "revoke")).toBe("forbidden");
    });

    it("calls a link whose helper left, or that is gone, invalid when joining", () => {
        expect(inviteErrorKind(err(409, "LATTICE_BOT_NOT_IN_SPACE"), "redeem")).toBe("invalid");
        expect(inviteErrorKind(err(404, "M_NOT_FOUND"), "preview")).toBe("invalid");
        expect(inviteErrorKind(err(404, "M_NOT_FOUND"), "revoke")).toBe("failed");
    });

    it("reads the homeserver's errors and the helper's timeout", () => {
        const banned = new MatrixError({ errcode: "M_FORBIDDEN", error: "banned" }, 403);
        expect(inviteErrorKind(banned, "redeem")).toBe("banned");
        expect(inviteErrorKind(banned, "create")).toBe("forbidden");
        expect(inviteErrorKind(new MatrixError({ errcode: "M_LIMIT_EXCEEDED" }, 429), "create")).toBe("rate_limited");
        expect(inviteErrorKind(new MatrixError({ errcode: "M_UNKNOWN" }, 500), "create")).toBe("failed");
        expect(inviteErrorKind(new HelperTimeoutError(), "create")).toBe("helper_timeout");
        expect(inviteErrorKind(new Error("boom"), "create")).toBe("failed");
    });
});
