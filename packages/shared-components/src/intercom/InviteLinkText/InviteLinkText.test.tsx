/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render, screen } from "@test-utils";
import React, { type JSX } from "react";
import { describe, it, expect } from "vitest";

import {
    durationOf,
    type InviteErrorKind,
    type InviteRemainingTime,
    inviteErrorText,
    linkLifetimeText,
} from "./InviteLinkText";
import { useI18n } from "../../core/i18n/i18nContext";

const KINDS: InviteErrorKind[] = [
    "invalid",
    "banned",
    "rate_limited",
    "unreachable",
    "own_server_only",
    "forbidden",
    "helper_timeout",
    "address_taken",
    "failed",
];

function Errors(): JSX.Element {
    const { translate: _t } = useI18n();
    return (
        <ul>
            {KINDS.map((kind) => (
                <li key={kind}>{inviteErrorText(kind, _t)}</li>
            ))}
        </ul>
    );
}

function Lifetime({
    remaining,
    maxUses,
}: {
    remaining: InviteRemainingTime | null;
    maxUses: number | null;
}): JSX.Element {
    const { translate: _t } = useI18n();
    return <p>{linkLifetimeText(remaining, maxUses, _t)}</p>;
}

describe("InviteLinkText", () => {
    it("reads the choices of Expire after in their largest unit", () => {
        expect(durationOf(1800)).toEqual({ unit: "minutes", count: 30 });
        expect(durationOf(3600)).toEqual({ unit: "hours", count: 1 });
        expect(durationOf(21600)).toEqual({ unit: "hours", count: 6 });
        expect(durationOf(43200)).toEqual({ unit: "hours", count: 12 });
        expect(durationOf(86400)).toEqual({ unit: "days", count: 1 });
        expect(durationOf(604800)).toEqual({ unit: "days", count: 7 });
    });

    it("has a one-liner for each kind of error, and no codes", () => {
        render(<Errors />);
        const texts = screen.getAllByRole("listitem").map((li) => li.textContent);
        expect(texts).toEqual([
            "This invite is invalid or has expired.",
            "You were banned from this space.",
            "Too many tries, wait a minute.",
            "Can't reach the server of this invite.",
            "This invite only works for accounts on its own server.",
            "You may not do that in this space.",
            "Lattice Server's helper account didn't join. Try again in a moment.",
            "That address is taken. Try another one.",
            "Something went wrong. Try again.",
        ]);
    });

    it.each([
        [null, null, "Your invite link never expires."],
        [null, 1, "Your invite link expires after 1 use."],
        [{ unit: "days", count: 1 } as const, null, "Your invite link expires in 1 day."],
        [{ unit: "minutes", count: 30 } as const, 25, "Your invite link expires in 30 minutes or after 25 uses."],
    ])("says how long a link lasts: %o, %o", (remaining, maxUses, text) => {
        render(<Lifetime remaining={remaining} maxUses={maxUses} />);
        expect(screen.getByText(text)).toBeInTheDocument();
    });
});
