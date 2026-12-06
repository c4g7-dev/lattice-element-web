/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import { type Room } from "matrix-js-sdk/src/matrix";

import { showSpaceInvite } from "./space";
import { showInvitePeopleDialog } from "../intercom/invites/InvitePeopleDialog";
import { showRoomInviteDialog } from "../RoomInvite";

vi.mock("../intercom/invites/InvitePeopleDialog", () => ({ showInvitePeopleDialog: vi.fn() }));
vi.mock("../RoomInvite", () => ({ showRoomInviteDialog: vi.fn() }));

describe("showSpaceInvite", () => {
    const space = { roomId: "!space:example.org", getJoinRule: () => "invite" } as unknown as Room;

    it("opens Lattice's Invite people", () => {
        showSpaceInvite(space);
        expect(showInvitePeopleDialog).toHaveBeenCalledWith(space);
        expect(showRoomInviteDialog).not.toHaveBeenCalled();
    });

    it("opens Element's invite dialog straight away with text to search for", () => {
        showSpaceInvite(space, "grace");
        expect(showRoomInviteDialog).toHaveBeenCalledWith("!space:example.org", "grace");
    });
});
