/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { EventType, type Room } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { KnownMembership } from "matrix-js-sdk/src/types";

import { type InvitePeopleDeps, InvitePeopleViewModel } from "./InvitePeopleViewModel";
import {
    ACCESS_TOKEN,
    FakeInviteService,
    fakeHandle,
    FakeNetwork,
    FOREIGN_BASE,
    HELPER,
    INVITES_BASE,
    InvitesTestClient,
    mkLink,
} from "../../test/test-utils/lattice-invites";
import { type InviteLinkSettings } from "../../intercom/invites/InviteLinks";
import { findInviteService, forgetInviteServices } from "../../intercom/invites/InviteDiscovery";
import { withAccessToken } from "../../intercom/invites/AccessTokenAuth";

const SPACE = "!space:example.org";
const TOKEN = { matrixAccessToken: "access-token", baseUrl: INVITES_BASE };
const NOW = 1_765_000_000_000;

describe("InvitePeopleViewModel", () => {
    let client: InvitesTestClient;
    let service: FakeInviteService;
    let deps: InvitePeopleDeps;
    let saved: InviteLinkSettings | undefined;
    let onFinished: Mock<() => void>;
    let vm: InvitePeopleViewModel | undefined;

    const open = (space: Room, overrides: Partial<InvitePeopleDeps> = {}): InvitePeopleViewModel => {
        vm = new InvitePeopleViewModel({ client: client.asClient, space, onFinished, deps: { ...deps, ...overrides } });
        return vm;
    };
    const settled = async (model: InvitePeopleViewModel): Promise<void> => {
        await vi.waitFor(() => expect(model.getSnapshot().mode).not.toBe("loading"));
    };
    const posts = (): number => service.requests.filter((r) => r.method === "POST").length;

    beforeEach(() => {
        client = new InvitesTestClient();
        service = new FakeInviteService();
        saved = undefined;
        onFinished = vi.fn();
        deps = {
            findService: async () => fakeHandle(service),
            withAuth: (_client, _api, call) => call(TOKEN),
            copy: vi.fn(async () => true),
            inviteByName: vi.fn(),
            now: () => NOW,
            loadSettings: () => saved ?? { expiresInS: 604800, maxUses: null },
            saveSettings: (settings) => (saved = settings),
            turnOn: vi.fn(async (_client, space: Room, helperId: string) => {
                client.setState(space.roomId, EventType.RoomPowerLevels, {
                    users: { "@me:example.org": 100, [helperId]: 50 },
                    invite: 50,
                });
                client.setHelper(space.roomId, KnownMembership.Join);
            }),
            showsInviting: () => true,
        };
    });

    afterEach(() => {
        vm?.dispose();
        vm = undefined;
        vi.useRealTimers();
        vi.restoreAllMocks();
        forgetInviteServices();
    });

    describe("with the service and its helper in the space", () => {
        let space: Room;
        beforeEach(() => {
            space = client.addSpace(SPACE, { helper: { membership: KnownMembership.Join, level: 50 } });
        });

        it("makes a link of 7 days without a limit the first time", async () => {
            const model = open(space);
            await settled(model);
            const { mode, link, spaceName, canInviteByName } = model.getSnapshot();
            expect(mode).toBe("link");
            expect(spaceName).toBe("Harbour Club");
            expect(canInviteByName).toBe(true);
            expect(link).toEqual({
                url: "https://matrix.example.org/invite/NewLinkA",
                remaining: { unit: "days", count: 7 },
                maxUses: null,
            });
            const post = service.requests.find((r) => r.method === "POST");
            expect(post?.body).toEqual({ expires_in_s: 604800, max_uses: null });
        });

        it("shows the newest fitting link of the user rather than making another", async () => {
            service.links = [mkLink({ code: "Kp7wQm2R" }), mkLink({ code: "Ab3dE9xY", created_at: NOW - 7_200_000 })];
            const model = open(space);
            await settled(model);
            expect(model.getSnapshot().link?.url).toBe("https://matrix.example.org/invite/Kp7wQm2R");
            expect(posts()).toBe(0);
        });

        it("makes a new link with the choices of Edit invite link, and keeps them for next time", async () => {
            const model = open(space);
            await settled(model);
            model.onEdit();
            expect(model.getSnapshot().editing).toBe(true);
            model.onExpiryChange(3600);
            model.onMaxUsesChange(10);
            model.onGenerate();
            await vi.waitFor(() => expect(model.getSnapshot().editing).toBe(false));
            expect(service.requests.at(-1)?.body).toEqual({ expires_in_s: 3600, max_uses: 10 });
            expect(model.getSnapshot().link).toMatchObject({ remaining: { unit: "hours", count: 1 }, maxUses: 10 });
            expect(saved).toEqual({ expiresInS: 3600, maxUses: 10 });
        });

        it("makes a link that never expires and has no limit from 0 and 0", async () => {
            const model = open(space);
            await settled(model);
            model.onEdit();
            model.onExpiryChange(0);
            model.onMaxUsesChange(0);
            model.onGenerate();
            await vi.waitFor(() => expect(model.getSnapshot().link?.remaining).toBeNull());
            expect(service.requests.at(-1)?.body).toEqual({ expires_in_s: null, max_uses: null });
        });

        it("puts the choices back on Cancel", async () => {
            const model = open(space);
            await settled(model);
            model.onEdit();
            model.onExpiryChange(1800);
            model.onCancelEdit();
            expect(model.getSnapshot()).toMatchObject({ editing: false, expiresInS: 604800, maxUses: 0 });
        });

        it("copies the link and says so for a moment", async () => {
            const model = open(space);
            await settled(model);
            vi.useFakeTimers();
            model.onCopy();
            await vi.advanceTimersByTimeAsync(0);
            expect(deps.copy).toHaveBeenCalledWith("https://matrix.example.org/invite/NewLinkA");
            expect(model.getSnapshot().copied).toBe(true);
            await vi.advanceTimersByTimeAsync(2000);
            expect(model.getSnapshot().copied).toBe(false);
        });

        it("keeps the link and says why when a new one cannot be made", async () => {
            const model = open(space);
            await settled(model);
            service.answer("POST", /\/links$/, {
                status: 429,
                json: { errcode: "M_LIMIT_EXCEEDED", error: "Too many", retry_after_ms: 1000 },
            });
            model.onGenerate();
            await vi.waitFor(() => expect(model.getSnapshot().error).toBe("rate_limited"));
            expect(model.getSnapshot()).toMatchObject({ mode: "link", linkBusy: false });
        });

        it("offers to turn invite links on when the service says the helper is gone", async () => {
            service.answer("GET", /\/links$/, {
                status: 409,
                json: { errcode: "LATTICE_BOT_NOT_IN_SPACE", error: "not in space" },
            });
            const model = open(space);
            await settled(model);
            expect(model.getSnapshot()).toMatchObject({ mode: "turn_on" });
            expect(model.getSnapshot().error).toBeUndefined();
        });

        it("hands the search to Element's invite dialog and closes", async () => {
            const model = open(space);
            model.onSearch("gra");
            expect(onFinished).toHaveBeenCalled();
            expect(deps.inviteByName).toHaveBeenCalledWith(SPACE, "gra");
        });
    });

    it("shows the link of a public space with its address one click away", async () => {
        const space = client.addSpace(SPACE, { joinRule: "public", helper: { membership: "join", level: 50 } });
        client.setState(SPACE, EventType.RoomCanonicalAlias, { alias: "#harbour:example.org" });
        const model = open(space);
        await settled(model);
        expect(model.getSnapshot()).toMatchObject({
            mode: "link",
            addressLink: "https://matrix.to/#/#harbour:example.org",
        });
        model.onCopyAddress();
        await vi.waitFor(() => expect(model.getSnapshot().addressCopied).toBe(true));
        expect(deps.copy).toHaveBeenCalledWith("https://matrix.to/#/#harbour:example.org");
    });

    describe("with the service but not its helper", () => {
        it("lets an admin turn invite links on, then shows the link", async () => {
            const space = client.addSpace(SPACE);
            const model = open(space);
            await settled(model);
            expect(model.getSnapshot().mode).toBe("turn_on");
            model.onTurnOn();
            await vi.waitFor(() => expect(model.getSnapshot().mode).toBe("link"));
            expect(deps.turnOn).toHaveBeenCalledWith(client.asClient, space, HELPER);
            expect(model.getSnapshot().working).toBe(false);
        });

        it("says why turning on failed", async () => {
            const space = client.addSpace(SPACE);
            const { HelperTimeoutError } = await import("../../intercom/invites/HelperAccount");
            const model = open(space, { turnOn: vi.fn(async () => Promise.reject(new HelperTimeoutError())) });
            await settled(model);
            model.onTurnOn();
            await vi.waitFor(() => expect(model.getSnapshot().error).toBe("helper_timeout"));
            expect(model.getSnapshot()).toMatchObject({ mode: "turn_on", working: false });
        });

        it("asks others to ask an admin", async () => {
            const space = client.addSpace(SPACE);
            client.setState(SPACE, EventType.RoomPowerLevels, {
                users: { "@me:example.org": 50 },
                invite: 50,
                events: { "m.room.power_levels": 100 },
            });
            const model = open(space);
            await settled(model);
            expect(model.getSnapshot().mode).toBe("ask_admin");
        });

        it("shows the link when someone else turns invite links on", async () => {
            const space = client.addSpace(SPACE);
            const model = open(space);
            await settled(model);
            client.setState(SPACE, EventType.RoomPowerLevels, {
                users: { "@me:example.org": 100, [HELPER]: 50 },
                invite: 50,
            });
            client.setHelper(SPACE, KnownMembership.Join);
            await vi.waitFor(() => expect(model.getSnapshot().mode).toBe("link"));
        });
    });

    describe("without the service", () => {
        beforeEach(() => {
            deps.findService = async () => null;
        });

        it("gives the address of a public space", async () => {
            const space = client.addSpace(SPACE, { joinRule: "public" });
            client.setState(SPACE, EventType.RoomCanonicalAlias, { alias: "#harbour:example.org" });
            const model = open(space);
            await settled(model);
            expect(model.getSnapshot()).toMatchObject({
                mode: "address",
                addressLink: "https://matrix.to/#/#harbour:example.org",
            });
            model.onCopy();
            await vi.waitFor(() => expect(model.getSnapshot().copied).toBe(true));
            expect(deps.copy).toHaveBeenCalledWith("https://matrix.to/#/#harbour:example.org");
        });

        it("offers to give a public space without one an address, then gives it", async () => {
            const space = client.addSpace(SPACE, { joinRule: "public" });
            const model = open(space);
            await settled(model);
            expect(model.getSnapshot()).toMatchObject({
                mode: "create_address",
                canCreateAddress: true,
                addressLocalpart: "harbour-club",
                serverName: "example.org",
            });
            model.onAddressLocalpartChange("harbour club");
            model.onCreateAddress();
            await vi.waitFor(() => expect(model.getSnapshot().mode).toBe("address"));
            expect(client.createAlias).toHaveBeenCalledWith("#harbour-club:example.org", SPACE);
            expect(client.sendStateEvent).toHaveBeenCalledWith(
                SPACE,
                EventType.RoomCanonicalAlias,
                { alias: "#harbour-club:example.org" },
                "",
            );
            expect(model.getSnapshot().addressLink).toBe("https://matrix.to/#/#harbour-club:example.org");
        });

        it("says an address is taken", async () => {
            const { MatrixError } = await import("matrix-js-sdk/src/matrix");
            const space = client.addSpace(SPACE, { joinRule: "public" });
            client.createAlias.mockRejectedValueOnce(new MatrixError({ errcode: "M_UNKNOWN" }, 409));
            const model = open(space);
            await settled(model);
            model.onCreateAddress();
            await vi.waitFor(() => expect(model.getSnapshot().error).toBe("address_taken"));
            expect(model.getSnapshot()).toMatchObject({ mode: "create_address", working: false });
        });

        it("asks an admin for an address where the user may not set one", async () => {
            const space = client.addSpace(SPACE, { joinRule: "public", level: 0 });
            const model = open(space);
            await settled(model);
            expect(model.getSnapshot()).toMatchObject({ mode: "create_address", canCreateAddress: false });
        });

        it("says a private space needs Lattice Server", async () => {
            const space = client.addSpace(SPACE);
            const model = open(space);
            await settled(model);
            expect(model.getSnapshot().mode).toBe("private");
        });
    });

    it("says the service can't be reached, and tries again", async () => {
        const space = client.addSpace(SPACE, { helper: { membership: "join", level: 50 } });
        let answers = false;
        const model = open(space, {
            findService: async () => (answers ? fakeHandle(service) : { ...fakeHandle(service), info: undefined }),
        });
        await settled(model);
        expect(model.getSnapshot()).toMatchObject({ mode: "failed", error: "unreachable" });
        answers = true;
        model.onRetry();
        await vi.waitFor(() => expect(model.getSnapshot().mode).toBe("link"));
        expect(model.getSnapshot().error).toBeUndefined();
    });

    describe("with the app's own discovery and tokens", () => {
        let network: FakeNetwork;
        const real: Partial<InvitePeopleDeps> = {
            findService: (c) => findInviteService(c, network.fetch),
            withAuth: (c, api, call) => withAccessToken(c, api, call),
        };

        beforeEach(() => {
            network = new FakeNetwork(new FakeInviteService(), new FakeInviteService(FOREIGN_BASE));
        });

        it("makes the link with the session's access token at the homeserver's own service", async () => {
            const space = client.addSpace(SPACE, { helper: { membership: KnownMembership.Join, level: 50 } });
            const model = open(space, real);
            await settled(model);
            expect(model.getSnapshot().mode).toBe("link");
            const authorized = network.authorized();
            expect(authorized.map((r) => r.method)).toEqual(["GET", "POST"]);
            expect(network.hostsGiven(ACCESS_TOKEN)).toEqual(["matrix.example.org"]);
            expect(authorized.every((r) => r.headers["X-Matrix-Server-Name"] === undefined)).toBe(true);
            expect(client.getOpenIdToken).not.toHaveBeenCalled();
        });

        it("never gives the access token to a service the well-known puts at another origin", async () => {
            vi.spyOn(logger, "warn").mockImplementation(() => {});
            client.wellKnown = { ...client.wellKnown, "io.lattice.invites": { base_url: FOREIGN_BASE } };
            const space = client.addSpace(SPACE, { helper: { membership: KnownMembership.Join, level: 50 } });
            const model = open(space, real);
            await settled(model);
            // As without a service: a private space has no way in but an invite
            expect(model.getSnapshot().mode).toBe("private");
            expect(network.sent).toEqual([]);
            expect(client.getAccessToken).not.toHaveBeenCalled();
            expect(client.getOpenIdToken).not.toHaveBeenCalled();
        });
    });

    it("does not offer the search to those who may not invite", async () => {
        const space = client.addSpace(SPACE, { joinRule: "public", level: 0 });
        client.setState(SPACE, EventType.RoomCanonicalAlias, { alias: "#harbour:example.org" });
        const model = open(space);
        await settled(model);
        expect(model.getSnapshot()).toMatchObject({ canInviteByName: false, mode: "address" });
    });
});
