/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { render, screen } from "test-utils-rtl";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { type MatrixClient, Room } from "matrix-js-sdk/src/matrix";
import { stubClient } from "test-utils";

import { Tab } from "../../components/structures/TabbedView";
import { UserTab } from "../../components/views/dialogs/UserTab";
import DMRoomMap from "../../utils/DMRoomMap";
import { RoomSettingsMenuHeading, roomSettingsHeading, userSettingsHeading } from "./SettingsMenuHeadings";

const tab = (id: string): Tab<string> => new Tab(id, "common|general", null, <div />);

/** The heading shown above each of these tabs, in order, as TabbedView asks for them */
const headingsOf = (ids: string[]): unknown[] =>
    ids.map((id, i) => userSettingsHeading(tab(id), i > 0 ? tab(ids[i - 1]) : undefined));

describe("userSettingsHeading", () => {
    it("heads the person's tabs, the app's and Lattice's own", () => {
        expect(
            headingsOf([
                UserTab.Account,
                UserTab.SessionManager,
                UserTab.Appearance,
                UserTab.Notifications,
                UserTab.Preferences,
                UserTab.Keyboard,
                UserTab.Sidebar,
                UserTab.Voice,
                UserTab.Security,
                UserTab.Encryption,
                UserTab.Labs,
                UserTab.Mjolnir,
                UserTab.Help,
                UserTab.Intercom,
            ]),
        ).toEqual(["User settings", ...Array(9).fill(null), "App settings", null, null, "Lattice"]);
    });

    it("heads the app's tabs at the first of them there is", () => {
        expect(headingsOf([UserTab.Account, UserTab.Encryption, UserTab.Help, UserTab.Intercom])).toEqual([
            "User settings",
            null,
            "App settings",
            "Lattice",
        ]);
    });
});

describe("Space and Room settings' heading", () => {
    let client: MatrixClient;

    beforeAll(() => {
        client = stubClient();
        const dmRoomMap = new DMRoomMap(client);
        vi.spyOn(dmRoomMap, "getUserIdForRoomId");
        vi.spyOn(DMRoomMap, "shared").mockReturnValue(dmRoomMap);
    });

    const makeRoom = (): Room => {
        const room = new Room("!harbour:example.org", client, client.getSafeUserId());
        room.name = "Harbour";
        return room;
    };

    it("is the room's avatar and name, the avatar hidden from screen readers", () => {
        const { container } = render(<RoomSettingsMenuHeading room={makeRoom()} />);
        expect(screen.getByText("Harbour")).toBeInTheDocument();
        const avatar = container.querySelector(".mx_SettingsLayer_roomAvatar");
        expect(avatar).toHaveAttribute("aria-hidden", "true");
        expect(avatar?.firstElementChild).not.toBeNull();
    });

    it("is above the first tab only", () => {
        const heading = roomSettingsHeading(makeRoom());
        expect(heading(tab("GENERAL"), undefined)).not.toBeNull();
        expect(heading(tab("VISIBILITY"), tab("GENERAL"))).toBeNull();
    });
});
