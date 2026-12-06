/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventType, type Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

import {
    canTurnOffInviteLinks,
    canTurnOnInviteLinks,
    HelperTimeoutError,
    inviteLevel,
    isHelperReady,
    turnOffInviteLinks,
    turnOnInviteLinks,
} from "./HelperAccount";
import { ME } from "../../test/test-utils/roles";
import { HELPER, InvitesTestClient } from "../../test/test-utils/lattice-invites";

const SPACE = "!space:example.org";

describe("HelperAccount", () => {
    let client: InvitesTestClient;
    let space: Room;

    const setPowerLevels = (content: object): void => {
        client.setState(SPACE, EventType.RoomPowerLevels, content);
    };
    const setHelper = (membership: string): void => {
        client.setState(SPACE, EventType.RoomMember, { membership }, HELPER);
    };

    beforeEach(() => {
        client = new InvitesTestClient();
        space = client.addRoom(SPACE, { space: true });
        setPowerLevels({ users: { [ME]: 100 }, invite: 50, kick: 50, state_default: 50 });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("is ready when the helper has joined and may invite", () => {
        expect(inviteLevel(space)).toBe(50);
        expect(isHelperReady(space, HELPER)).toBe(false);
        setHelper(KnownMembership.Join);
        expect(isHelperReady(space, HELPER)).toBe(false);
        setPowerLevels({ users: { [ME]: 100, [HELPER]: 50 }, invite: 50 });
        expect(isHelperReady(space, HELPER)).toBe(true);
    });

    it("lets an admin turn invite links on, and a member who may invite only where no level must change", () => {
        expect(canTurnOnInviteLinks(space, ME, HELPER)).toBe(true);
        setPowerLevels({ users: { [ME]: 50 }, invite: 50, state_default: 50, events: { "m.room.power_levels": 100 } });
        expect(canTurnOnInviteLinks(space, ME, HELPER)).toBe(false);
        setPowerLevels({ users: { [ME]: 50 }, invite: 0, events: { "m.room.power_levels": 100 } });
        expect(canTurnOnInviteLinks(space, ME, HELPER)).toBe(true);
        setPowerLevels({ users: { [ME]: 0 }, invite: 50 });
        expect(canTurnOnInviteLinks(space, ME, HELPER)).toBe(false);
    });

    it("does not offer to turn on links for a banned helper", () => {
        setHelper(KnownMembership.Ban);
        expect(canTurnOnInviteLinks(space, ME, HELPER)).toBe(false);
    });

    it("raises the helper's level, invites it and waits for it to join", async () => {
        vi.useFakeTimers();
        const done = turnOnInviteLinks(client.asClient, space, HELPER);
        await vi.advanceTimersByTimeAsync(0);
        expect(client.setPowerLevel).toHaveBeenCalledWith(SPACE, HELPER, 50);
        expect(client.invite).toHaveBeenCalledWith(SPACE, HELPER);
        setHelper(KnownMembership.Join);
        await vi.advanceTimersByTimeAsync(500);
        await expect(done).resolves.toBeUndefined();
    });

    it("neither raises a level that is enough nor invites a helper that is invited already", async () => {
        setPowerLevels({ users: { [ME]: 100, [HELPER]: 50 }, invite: 50 });
        setHelper(KnownMembership.Invite);
        vi.useFakeTimers();
        const done = turnOnInviteLinks(client.asClient, space, HELPER);
        setHelper(KnownMembership.Join);
        await vi.advanceTimersByTimeAsync(500);
        await done;
        expect(client.setPowerLevel).not.toHaveBeenCalled();
        expect(client.invite).not.toHaveBeenCalled();
    });

    it("gives up after 20 seconds", async () => {
        vi.useFakeTimers();
        const done = turnOnInviteLinks(client.asClient, space, HELPER).catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(20_500);
        expect(await done).toBeInstanceOf(HelperTimeoutError);
    });

    it("lets those who may kick the helper turn invite links off", async () => {
        expect(canTurnOffInviteLinks(space, ME, HELPER)).toBe(false);
        setHelper(KnownMembership.Join);
        setPowerLevels({ users: { [ME]: 100, [HELPER]: 50 }, invite: 50, kick: 50 });
        expect(canTurnOffInviteLinks(space, ME, HELPER)).toBe(true);
        setPowerLevels({ users: { [ME]: 50, [HELPER]: 50 }, invite: 50, kick: 50 });
        expect(canTurnOffInviteLinks(space, ME, HELPER)).toBe(false);
        await turnOffInviteLinks(client.asClient, space, HELPER);
        expect(client.kick).toHaveBeenCalledWith(SPACE, HELPER);
    });
});
