/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventType, type MatrixClient } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import { hasInvitesTab, invitesSettingsTab } from "./InviteLinksSettingsTab";
import { forgetInviteServices } from "./InviteDiscovery";
import { FOREIGN_BASE, InvitesTestClient, WELL_KNOWN } from "../../test/test-utils/lattice-invites";

const SPACE = "!space:example.org";

describe("the Invites tab of a space's settings", () => {
    let client: InvitesTestClient;

    beforeEach(() => {
        client = new InvitesTestClient();
        client.wellKnown = WELL_KNOWN;
        client.addSpace(SPACE);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        forgetInviteServices();
    });

    const has = (): boolean => hasInvitesTab(client as unknown as MatrixClient, client.getRoom(SPACE)!);

    it("is there for those who may invite, where the server has the service", () => {
        expect(has()).toBe(true);
        const tab = invitesSettingsTab(client as unknown as MatrixClient, client.getRoom(SPACE)!, "INVITES");
        expect(tab?.id).toBe("INVITES");
    });

    it("is not there for those who may not invite", () => {
        client.setState(SPACE, EventType.RoomPowerLevels, { users: {}, invite: 50 });
        expect(has()).toBe(false);
    });

    it("is not there without the service", () => {
        client.wellKnown = { "m.homeserver": { base_url: "https://matrix.example.org" } };
        expect(has()).toBe(false);
        expect(invitesSettingsTab(client as unknown as MatrixClient, client.getRoom(SPACE)!, "INVITES")).toBeNull();
    });

    it("is not there where the service is at another origin than the homeserver", () => {
        vi.spyOn(logger, "warn").mockImplementation(() => {});
        client.wellKnown = { ...WELL_KNOWN, "io.lattice.invites": { base_url: FOREIGN_BASE } };
        expect(has()).toBe(false);
    });
});
