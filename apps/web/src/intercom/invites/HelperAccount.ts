/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { EventType, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

/**
 * The invite service's helper account in a space: whether it is there and may invite, and
 * bringing it in ("Turn on invite links") or sending it away ("Turn off invite links").
 */

/** How long "Turn on invite links" waits for the helper account to join. */
export const HELPER_JOIN_TIMEOUT_MS = 20_000;

/** The helper account did not join in time. */
export class HelperTimeoutError extends Error {
    public constructor() {
        super("The invite service's helper account did not join in time");
        this.name = "HelperTimeoutError";
    }
}

interface PowerLevels {
    users?: Record<string, unknown>;
    users_default?: unknown;
    invite?: unknown;
    kick?: unknown;
}

function powerLevels(space: Room): PowerLevels | undefined {
    return space.currentState.getStateEvents(EventType.RoomPowerLevels, "")?.getContent<PowerLevels>();
}

function level(value: unknown, fallback: number): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

/** The power level the space asks for to invite. */
export function inviteLevel(space: Room): number {
    const content = powerLevels(space);
    return content ? level(content.invite, 0) : 0;
}

/** A user's power level in the space, as the power levels give it (the room's creators aside). */
function levelOf(space: Room, userId: string): number {
    const member = space.getMember(userId);
    if (member) return member.powerLevel;
    const content = powerLevels(space);
    if (!content) return 0;
    const users = content.users ?? {};
    return userId in users ? level(users[userId], 0) : level(content.users_default, 0);
}

/** The helper account's membership in the space: join, invite, leave, ban, or undefined. */
export function helperMembership(space: Room, helperId: string): string | undefined {
    return space.getMember(helperId)?.membership;
}

/** Whether the helper account is in the space and may invite there: links can be made. */
export function isHelperReady(space: Room, helperId: string): boolean {
    return helperMembership(space, helperId) === KnownMembership.Join && levelOf(space, helperId) >= inviteLevel(space);
}

/**
 * Whether the user may turn invite links on: invite the helper account and, where its level is
 * below the space's invite level, raise it (which needs leave to change the power levels).
 */
export function canTurnOnInviteLinks(space: Room, userId: string, helperId: string): boolean {
    if (space.getMyMembership() !== KnownMembership.Join) return false;
    if (helperMembership(space, helperId) === KnownMembership.Ban) return false;
    if (!space.canInvite(userId)) return false;
    if (levelOf(space, helperId) >= inviteLevel(space)) return true;
    return space.currentState.maySendStateEvent(EventType.RoomPowerLevels, userId);
}

/** Whether the user may turn invite links off: remove the helper account from the space. */
export function canTurnOffInviteLinks(space: Room, userId: string, helperId: string): boolean {
    const membership = helperMembership(space, helperId);
    if (membership !== KnownMembership.Join && membership !== KnownMembership.Invite) return false;
    const mine = levelOf(space, userId);
    return space.currentState.hasSufficientPowerLevelFor("kick", mine) && mine > levelOf(space, helperId);
}

/** Waits for the helper account to have joined, looking twice a second. */
function waitForJoin(space: Room, helperId: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
        const started = Date.now();
        const look = (): void => {
            if (helperMembership(space, helperId) === KnownMembership.Join) {
                resolve();
            } else if (Date.now() - started >= timeoutMs) {
                reject(new HelperTimeoutError());
            } else {
                setTimeout(look, 500);
            }
        };
        look();
    });
}

/**
 * "Turn on invite links": raises the helper account's power level to the space's invite level
 * where it is lower, invites it (it joins by itself when someone who may invite invites it),
 * and waits for it to join.
 * @throws HelperTimeoutError when it has not joined within `timeoutMs`
 */
export async function turnOnInviteLinks(
    client: MatrixClient,
    space: Room,
    helperId: string,
    timeoutMs = HELPER_JOIN_TIMEOUT_MS,
): Promise<void> {
    const needed = inviteLevel(space);
    if (levelOf(space, helperId) < needed) {
        await client.setPowerLevel(space.roomId, helperId, needed);
    }
    const membership = helperMembership(space, helperId);
    if (membership !== KnownMembership.Join && membership !== KnownMembership.Invite) {
        await client.invite(space.roomId, helperId);
    }
    await waitForJoin(space, helperId, timeoutMs);
}

/** "Turn off invite links": removes the helper account, which revokes all of the space's links. */
export async function turnOffInviteLinks(client: MatrixClient, space: Room, helperId: string): Promise<void> {
    await client.kick(space.roomId, helperId);
}
