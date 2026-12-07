/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { act, render, screen } from "test-utils-rtl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MatrixClient, Room } from "matrix-js-sdk/src/matrix";

import { stubClient, withClientContextRenderOptions } from "test-utils";
import { RoomSwitchCover, roomSwitchCover } from "./RoomSwitchCover";
import DMRoomMap from "../utils/DMRoomMap";

describe("RoomSwitchCover", () => {
    let client: MatrixClient;
    let room: Room;

    beforeEach(() => {
        client = stubClient();
        room = new Room("!general:example.org", client, client.getSafeUserId());
        room.name = "general";
        client.getRoom = (id) => (id === room.roomId ? room : null);
        // not a DM
        vi.spyOn(DMRoomMap, "shared").mockReturnValue({ getUserIdForRoomId: () => undefined } as unknown as DMRoomMap);
    });

    afterEach(() => {
        roomSwitchCover.hide();
        vi.restoreAllMocks();
    });

    it("draws nothing while no room is on its way", () => {
        const { container } = render(<RoomSwitchCover />, withClientContextRenderOptions(client));
        expect(container).toBeEmptyDOMElement();
    });

    it("draws the room's header, as the room's own is laid out, until it is taken off", () => {
        const { container } = render(<RoomSwitchCover />, withClientContextRenderOptions(client));

        act(() => roomSwitchCover.show(room.roomId));
        const cover = screen.getByTestId("room-switch-cover");
        expect(cover).toHaveAttribute("aria-hidden", "true");
        expect(cover.querySelector(".mx_RoomHeader .mx_RoomHeader_heading")).toHaveTextContent("general");
        expect(cover.querySelector(".mx_RoomHeader .mx_BaseAvatar")).not.toBeNull();
        // and nothing of a timeline
        expect(cover.querySelector(".mx_EventTile, .mx_ScrollPanel")).toBeNull();

        act(() => roomSwitchCover.hide());
        expect(container).toBeEmptyDOMElement();
    });

    it("draws nothing for a room the client does not know", () => {
        const { container } = render(<RoomSwitchCover />, withClientContextRenderOptions(client));
        act(() => roomSwitchCover.show("!unknown:example.org"));
        expect(container).toBeEmptyDOMElement();
        expect(roomSwitchCover.roomId).toBe("!unknown:example.org");
    });
});
