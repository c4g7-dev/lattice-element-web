/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { type I18nApi } from "@element-hq/element-web-module-api";

/** How long a new invite link lasts, in seconds; 0 is never. The service takes exactly these. */
export const INVITE_EXPIRY_CHOICES = [1800, 3600, 21600, 43200, 86400, 604800, 0] as const;

/** How many times a new invite link can be used; 0 is no limit. The service takes exactly these. */
export const INVITE_MAX_USES_CHOICES = [0, 1, 5, 10, 25, 50, 100] as const;

/**
 * What went wrong, as the apps tell it: one sentence each, never the service's codes.
 * - invalid: the link expired, was used up or revoked, or never existed;
 * - banned: the user is banned from the space;
 * - rate_limited: too many tries in a short time;
 * - unreachable: the invite's server did not answer, or not as Lattice Server does;
 * - own_server_only: the invite's server takes its own users only;
 * - forbidden: the user may not do that in the space;
 * - helper_timeout: the helper account did not join in time;
 * - address_taken: the space's new address belongs to another room;
 * - failed: anything else.
 */
export type InviteErrorKind =
    | "invalid"
    | "banned"
    | "rate_limited"
    | "unreachable"
    | "own_server_only"
    | "forbidden"
    | "helper_timeout"
    | "address_taken"
    | "failed";

/** The time left until a link expires, in its largest whole unit. */
export interface InviteRemainingTime {
    unit: "days" | "hours" | "minutes";
    count: number;
}

type Translate = I18nApi["translate"];

/** The sentence for what went wrong. */
export function inviteErrorText(kind: InviteErrorKind, _t: Translate): string {
    switch (kind) {
        case "invalid":
            return _t("intercom|invites|errors|invalid");
        case "banned":
            return _t("intercom|invites|errors|banned");
        case "rate_limited":
            return _t("intercom|invites|errors|rate_limited");
        case "unreachable":
            return _t("intercom|invites|errors|unreachable");
        case "own_server_only":
            return _t("intercom|invites|errors|own_server_only");
        case "forbidden":
            return _t("intercom|invites|errors|forbidden");
        case "helper_timeout":
            return _t("intercom|invites|errors|helper_timeout");
        case "address_taken":
            return _t("intercom|invites|errors|address_taken");
        default:
            return _t("intercom|invites|errors|failed");
    }
}

/** A time such as "7 days", "1 hour" or "30 minutes". */
export function remainingTimeText(time: InviteRemainingTime, _t: Translate): string {
    switch (time.unit) {
        case "days":
            return _t("intercom|invites|time|days", { count: time.count });
        case "hours":
            return _t("intercom|invites|time|hours", { count: time.count });
        default:
            return _t("intercom|invites|time|minutes", { count: time.count });
    }
}

/** The largest whole unit of a duration in seconds, as the choices of "Expire after" have them. */
export function durationOf(seconds: number): InviteRemainingTime {
    if (seconds % 86400 === 0) return { unit: "days", count: seconds / 86400 };
    if (seconds % 3600 === 0) return { unit: "hours", count: seconds / 3600 };
    return { unit: "minutes", count: Math.round(seconds / 60) };
}

/** A choice of "Expire after": "30 minutes" … "7 days", or "Never" for 0. */
export function expiryChoiceText(seconds: number, _t: Translate): string {
    return seconds ? remainingTimeText(durationOf(seconds), _t) : _t("intercom|invites|never");
}

/** A choice of "Max number of uses": "No limit" for 0, else "10 uses". */
export function maxUsesChoiceText(uses: number, _t: Translate): string {
    return uses ? _t("intercom|invites|uses", { count: uses }) : _t("intercom|invites|no_limit");
}

/**
 * The line under a link: "Your invite link expires in 7 days.", "… or after 10 uses.",
 * "… expires after 10 uses." or "… never expires."
 */
export function linkLifetimeText(remaining: InviteRemainingTime | null, maxUses: number | null, _t: Translate): string {
    if (remaining && maxUses) {
        return _t("intercom|invites|lifetime_time_uses", { time: remainingTimeText(remaining, _t), count: maxUses });
    }
    if (remaining) return _t("intercom|invites|lifetime_time", { time: remainingTimeText(remaining, _t) });
    if (maxUses) return _t("intercom|invites|lifetime_uses", { count: maxUses });
    return _t("intercom|invites|lifetime_never");
}
