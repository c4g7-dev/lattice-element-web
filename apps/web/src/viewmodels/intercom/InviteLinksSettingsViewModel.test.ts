/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventType, type Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

import { type InviteLinksSettingsDeps, InviteLinksSettingsViewModel } from "./InviteLinksSettingsViewModel";
import {
    FakeInviteService,
    fakeHandle,
    HELPER,
    INVITES_BASE,
    InvitesTestClient,
    mkLink,
} from "../../test/test-utils/lattice-invites";

const SPACE = "!space:example.org";
const TOKEN = { matrixAccessToken: "access-token", baseUrl: INVITES_BASE };
const NOW = 1_765_000_000_000;
const ME = "@me:example.org";
const GRACE = "@grace:example.org";

describe("InviteLinksSettingsViewModel", () => {
    let client: InvitesTestClient;
    let service: FakeInviteService;
    let deps: InviteLinksSettingsDeps;
    let space: Room;
    let vm: InviteLinksSettingsViewModel | undefined;

    const open = (): InviteLinksSettingsViewModel => {
        vm = new InviteLinksSettingsViewModel({ client: client.asClient, space, deps });
        return vm;
    };
    const settled = async (model: InviteLinksSettingsViewModel): Promise<void> => {
        await vi.waitFor(() => expect(model.getSnapshot().status).not.toBe("loading"));
    };

    beforeEach(() => {
        client = new InvitesTestClient();
        service = new FakeInviteService();
        space = client.addSpace(SPACE, { helper: { membership: KnownMembership.Join, level: 50 } });
        client.setState(SPACE, EventType.RoomMember, { membership: "join", displayname: "Grace Hopper" }, GRACE);
        service.links = [
            mkLink({ code: "Kp7wQm2R", created_by: GRACE, max_uses: 10, uses: 3 }),
            mkLink({ code: "Ab3dE9xY", created_by: ME, expires_at: null, uses: 12 }),
        ];
        deps = {
            findService: async () => fakeHandle(service),
            withAuth: (_client, _api, call) => call(TOKEN),
            now: () => NOW,
            confirmTurnOff: vi.fn(async () => true),
            turnOn: vi.fn(async () => {}),
            turnOff: vi.fn(async () => {
                client.setHelper(SPACE, KnownMembership.Leave);
            }),
        };
    });

    afterEach(() => {
        vm?.dispose();
        vm = undefined;
    });

    it("lists the active links with who made them, their uses and when they expire", async () => {
        const model = open();
        await settled(model);
        expect(model.getSnapshot()).toMatchObject({ status: "ready", canTurnOff: true });
        expect(model.getSnapshot().links).toEqual([
            {
                code: "Kp7wQm2R",
                url: "https://matrix.example.org/invite/Kp7wQm2R",
                creator: "Grace Hopper",
                uses: 3,
                maxUses: 10,
                remaining: { unit: "days", count: 7 },
                canRevoke: true,
                revoking: false,
            },
            {
                code: "Ab3dE9xY",
                url: "https://matrix.example.org/invite/Ab3dE9xY",
                creator: "@me:example.org",
                uses: 12,
                maxUses: null,
                remaining: null,
                canRevoke: true,
                revoking: false,
            },
        ]);
    });

    it("lets a member revoke only their own links", async () => {
        client.setState(SPACE, EventType.RoomPowerLevels, {
            users: { [ME]: 0, [HELPER]: 50 },
            invite: 0,
            kick: 50,
            state_default: 50,
        });
        const model = open();
        await settled(model);
        expect(model.getSnapshot().links.map((l) => l.canRevoke)).toEqual([false, true]);
        expect(model.getSnapshot().canTurnOff).toBe(false);
    });

    it("revokes a link", async () => {
        const model = open();
        await settled(model);
        model.onRevoke("Kp7wQm2R");
        expect(model.getSnapshot().links[0].revoking).toBe(true);
        await vi.waitFor(() => expect(model.getSnapshot().links).toHaveLength(1));
        expect(service.requests.at(-1)).toMatchObject({ method: "DELETE", path: "/v1/links/Kp7wQm2R" });
        expect(model.getSnapshot().links[0].code).toBe("Ab3dE9xY");
    });

    it("takes a link the service no longer knows off the list", async () => {
        const model = open();
        await settled(model);
        service.links = [];
        model.onRevoke("Kp7wQm2R");
        await vi.waitFor(() => expect(model.getSnapshot().links).toHaveLength(1));
        expect(model.getSnapshot().error).toBeUndefined();
    });

    it("says why a link could not be revoked and keeps it", async () => {
        service.answer("DELETE", "/v1/links/Kp7wQm2R", { status: 403, json: { errcode: "M_FORBIDDEN", error: "no" } });
        const model = open();
        await settled(model);
        model.onRevoke("Kp7wQm2R");
        await vi.waitFor(() => expect(model.getSnapshot().error).toBe("forbidden"));
        expect(model.getSnapshot().links.map((l) => [l.code, l.revoking])).toEqual([
            ["Kp7wQm2R", false],
            ["Ab3dE9xY", false],
        ]);
    });

    it("turns invite links off after the confirmation", async () => {
        const model = open();
        await settled(model);
        model.onTurnOff();
        await vi.waitFor(() => expect(model.getSnapshot().status).toBe("off"));
        expect(deps.confirmTurnOff).toHaveBeenCalledWith(space);
        expect(deps.turnOff).toHaveBeenCalledWith(client.asClient, space, HELPER);
        expect(model.getSnapshot()).toMatchObject({ links: [], canTurnOff: false, canTurnOn: true, working: false });
    });

    it("leaves invite links on when the confirmation is declined", async () => {
        vi.mocked(deps.confirmTurnOff).mockResolvedValueOnce(false);
        const model = open();
        await settled(model);
        model.onTurnOff();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(deps.turnOff).not.toHaveBeenCalled();
        expect(model.getSnapshot().status).toBe("ready");
    });

    it("says invite links are off where the helper is not in the space, and turns them on", async () => {
        client.setHelper(SPACE, KnownMembership.Leave);
        vi.mocked(deps.turnOn).mockImplementationOnce(async () => {
            client.setHelper(SPACE, KnownMembership.Join);
        });
        const model = open();
        await settled(model);
        expect(model.getSnapshot()).toMatchObject({ status: "off", canTurnOn: true, canTurnOff: false });
        model.onTurnOn();
        await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
        expect(model.getSnapshot().links).toHaveLength(2);
    });

    it("says the service can't be reached, and tries again", async () => {
        service.answer("GET", /\/links$/, "network-error");
        const model = open();
        await settled(model);
        expect(model.getSnapshot()).toMatchObject({ status: "failed", error: "unreachable" });
        service = new FakeInviteService();
        service.links = [mkLink()];
        model.onRetry();
        await vi.waitFor(() => expect(model.getSnapshot().status).toBe("ready"));
        expect(model.getSnapshot().links).toHaveLength(1);
    });
});
