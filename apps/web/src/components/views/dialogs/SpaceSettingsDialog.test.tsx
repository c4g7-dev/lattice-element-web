/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { act, fireEvent, render, screen } from "test-utils-rtl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MatrixClient, Room } from "matrix-js-sdk/src/matrix";
import { stubClient } from "test-utils";

import SpaceSettingsDialog from "./SpaceSettingsDialog";
import DMRoomMap from "../../../utils/DMRoomMap";

describe("<SpaceSettingsDialog />", () => {
    let client: MatrixClient;
    let space: Room;

    beforeEach(() => {
        client = stubClient();
        const dmRoomMap = new DMRoomMap(client);
        vi.spyOn(dmRoomMap, "getUserIdForRoomId");
        vi.spyOn(DMRoomMap, "shared").mockReturnValue(dmRoomMap);
        space = new Room("!harbour:example.org", client, client.getSafeUserId());
        space.name = "Harbour";
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe("Lattice: the whole window", () => {
        it("shows the space's name above the menu, and is still named after the settings", () => {
            const { container } = render(
                <SpaceSettingsDialog matrixClient={client} space={space} onFinished={vi.fn()} />,
            );

            expect(container.querySelector(".mx_SpaceSettingsDialog")).toHaveClass("mx_SettingsLayer");
            const list = container.querySelector("[role=tablist]")!;
            expect(list.firstElementChild).toHaveClass("mx_TabbedView_tabHeading");
            expect(list.firstElementChild).toHaveTextContent("Harbour");
            expect(screen.getByRole("dialog")).toHaveAccessibleName("Settings - Harbour");
        });

        it("closes on Escape once it has gone", () => {
            vi.useFakeTimers();
            const onFinished = vi.fn();
            const { container } = render(
                <SpaceSettingsDialog matrixClient={client} space={space} onFinished={onFinished} />,
            );

            fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
            expect(container.querySelector(".mx_SpaceSettingsDialog")).toHaveClass("mx_SettingsLayer_closing");
            expect(onFinished).not.toHaveBeenCalled();
            act(() => {
                vi.advanceTimersByTime(150);
            });
            expect(onFinished).toHaveBeenCalledTimes(1);
        });
    });
});
