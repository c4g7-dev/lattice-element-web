/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import {
    MAX_EGRESS_BUDGET_MBPS,
    MIN_EGRESS_BUDGET_MBPS,
    parseServerEgressBudget,
    serverEgressBudget,
} from "./ServerEgressBudget";

/** A well-known of example.org with the budget set to `value`. */
const wellKnown = (value: unknown): Record<string, unknown> => ({
    "m.homeserver": { base_url: "https://matrix.example.org" },
    "io.lattice.media": { server_egress_budget_mbps: value },
});

describe("parseServerEgressBudget", () => {
    it("reads the budget the server publishes", () => {
        expect(parseServerEgressBudget(wellKnown(80))).toBe(80);
        expect(parseServerEgressBudget(wellKnown(12.5))).toBe(12.5);
        expect(parseServerEgressBudget(wellKnown(MIN_EGRESS_BUDGET_MBPS))).toBe(MIN_EGRESS_BUDGET_MBPS);
        expect(parseServerEgressBudget(wellKnown(MAX_EGRESS_BUDGET_MBPS))).toBe(MAX_EGRESS_BUDGET_MBPS);
    });

    it.each([
        ["a string", "80"],
        ["an empty string", ""],
        ["zero", 0],
        ["a negative number", -80],
        ["an absurdly high number", 1e12],
        ["just above the most a server may say", MAX_EGRESS_BUDGET_MBPS + 1],
        ["less than a kilobit", 0.0000001],
        ["infinity", Infinity],
        ["not a number", NaN],
        ["null", null],
        ["a boolean", true],
        ["an object", { mbps: 80 }],
        ["an array", [80]],
    ])("takes %s for no budget", (_, value) => {
        expect(parseServerEgressBudget(wellKnown(value))).toBeUndefined();
    });

    it("is no budget where the server publishes none", () => {
        expect(parseServerEgressBudget(null)).toBeUndefined();
        expect(parseServerEgressBudget(undefined)).toBeUndefined();
        expect(parseServerEgressBudget("io.lattice.media")).toBeUndefined();
        expect(parseServerEgressBudget({})).toBeUndefined();
        expect(parseServerEgressBudget({ "io.lattice.media": null })).toBeUndefined();
        expect(parseServerEgressBudget({ "io.lattice.media": "80" })).toBeUndefined();
        expect(parseServerEgressBudget({ "io.lattice.media": [80] })).toBeUndefined();
        expect(parseServerEgressBudget({ "io.lattice.media": {} })).toBeUndefined();
        // The key without the prefix is somebody else's
        expect(parseServerEgressBudget({ server_egress_budget_mbps: 80 })).toBeUndefined();
    });
});

describe("serverEgressBudget", () => {
    it("reads the well-known the client fetched", () => {
        const client = { getClientWellKnown: vi.fn().mockReturnValue(wellKnown(80)) } as unknown as MatrixClient;
        expect(serverEgressBudget(client)).toBe(80);
    });

    it("is no budget before the client has a well-known", () => {
        const client = { getClientWellKnown: vi.fn().mockReturnValue(undefined) } as unknown as MatrixClient;
        expect(serverEgressBudget(client)).toBeUndefined();
    });
});
