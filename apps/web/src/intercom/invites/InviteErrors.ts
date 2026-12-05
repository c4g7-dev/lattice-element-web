/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { MatrixError } from "matrix-js-sdk/src/matrix";
import { type InviteErrorKind } from "@element-hq/web-shared-components";

import { InviteServiceError } from "./InviteService";
import { HelperTimeoutError } from "./HelperAccount";

/** What was being done when it went wrong. */
export type InviteAction = "preview" | "redeem" | "create" | "list" | "revoke";

interface Options {
    /** For redeem: whether the user is banned from the space, as far as the client knows */
    isBanned?: () => boolean;
}

/**
 * Which of the apps' one-liners an error is. The service's codes are never shown:
 * - no answer, 502 (the homeserver could not be reached), other 5xx, an answer that is not the
 *   service's, and 401 (the invite's server could not check who the user is) → unreachable;
 * - 410 `LATTICE_INVITE_INVALID` (expired, used up, revoked, unknown) → invalid, and so is a
 *   link whose helper account has left (409 on redeem) or that is gone (404);
 * - 429 → rate_limited;
 * - 403 on redeem → banned, unless the service takes its own server's users only, which it
 *   says in its text; 403 otherwise → forbidden.
 * The homeserver's errors (joining after a redeem, inviting the helper account) are read the
 * same way for 403 and 429.
 */
export function inviteErrorKind(error: unknown, action: InviteAction, { isBanned }: Options = {}): InviteErrorKind {
    if (error instanceof HelperTimeoutError) return "helper_timeout";
    if (error instanceof MatrixError) {
        if (error.httpStatus === 429) return "rate_limited";
        if (error.httpStatus === 403) return action === "redeem" ? "banned" : "forbidden";
        return "failed";
    }
    if (!(error instanceof InviteServiceError)) return "failed";
    const { status, errcode } = error;
    if (errcode === "LATTICE_INVITE_INVALID" || status === 410) return "invalid";
    if (errcode === "M_LIMIT_EXCEEDED" || status === 429) return "rate_limited";
    if (status === 0 || status >= 500 || status === 401 || errcode === "LATTICE_NOT_A_SERVICE") return "unreachable";
    if (errcode === "M_FORBIDDEN" || status === 403) {
        if (action !== "redeem") return "forbidden";
        if (isBanned?.()) return "banned";
        if (/own users/i.test(error.message)) return "own_server_only";
        return "banned";
    }
    if (action === "redeem" || action === "preview") {
        if (errcode === "LATTICE_BOT_NOT_IN_SPACE" || errcode === "M_NOT_FOUND") return "invalid";
    }
    return "failed";
}
