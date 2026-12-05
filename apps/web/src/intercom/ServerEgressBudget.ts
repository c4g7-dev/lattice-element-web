/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";

/** The key of `.well-known/matrix/client` Lattice Server publishes its call budget under. */
export const LATTICE_MEDIA_WELL_KNOWN_KEY = "io.lattice.media";

/** The URL parameter the call (the Lattice build of Element Call) is given the budget in. */
export const EGRESS_BUDGET_URL_PARAM = "intercomEgressBudgetMbps";

/** The most a server may say it can send, 100 Gbit/s; anything more is a mistake, and ignored. */
export const MAX_EGRESS_BUDGET_MBPS = 100_000;

/** The least, 1 kbit/s; anything less is a mistake too (and would not be written as a plain number). */
export const MIN_EGRESS_BUDGET_MBPS = 0.001;

/**
 * Reads the server's egress budget out of its `.well-known/matrix/client`:
 * `"io.lattice.media": { "server_egress_budget_mbps": <number> }`, the server's upload capacity
 * for calls (80 % of its uplink), in Mbit/s.
 *
 * Only a JSON number from {@link MIN_EGRESS_BUDGET_MBPS} to {@link MAX_EGRESS_BUDGET_MBPS} counts.
 * A string, zero, a negative number, an absurdly high one or anything else is no budget: the call
 * then works as it does without one.
 */
export function parseServerEgressBudget(wellKnown: unknown): number | undefined {
    if (typeof wellKnown !== "object" || wellKnown === null) return undefined;
    const media = (wellKnown as Record<string, unknown>)[LATTICE_MEDIA_WELL_KNOWN_KEY];
    if (typeof media !== "object" || media === null || Array.isArray(media)) return undefined;
    const mbps = (media as Record<string, unknown>).server_egress_budget_mbps;
    return typeof mbps === "number" && mbps >= MIN_EGRESS_BUDGET_MBPS && mbps <= MAX_EGRESS_BUDGET_MBPS
        ? mbps
        : undefined;
}

/** The egress budget the user's homeserver publishes, as the client last fetched its well-known. */
export function serverEgressBudget(client: MatrixClient): number | undefined {
    return parseServerEgressBudget(client.getClientWellKnown());
}
