/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { fireEvent, render, screen, within } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventType, type MatrixClient } from "matrix-js-sdk/src/matrix";

import { hasWelcomeTab, WelcomeSettingsTab } from "./WelcomeSettingsTab";
import { showWelcomeDialog } from "./WelcomeDialog";
import { ME, WelcomeTestClient } from "../../test/test-utils/welcome";

vi.mock("./WelcomeDialog", () => ({ showWelcomeDialog: vi.fn() }));

const SPACE = "!harbour:example.org";
const RULES = "!rules:example.org";
const HELLO = "!hello:example.org";
const CHANNELS = ["rules", "hello", "builds", "forecasts", "tides", "lounge"].map((name) => ({
    roomId: `!${name}:example.org`,
    name,
}));

const CONTENT = {
    "enabled": true,
    "description": "A harbour for people who build weather stations.",
    "org.example.banner": "mxc://example.org/banner",
    "channels": [
        { "room_id": RULES, "title": "Read the rules", "emoji": "📜", "org.example.colour": "teal" },
        { room_id: HELLO, title: "Say hello" },
    ],
};

/** The content of the last io.lattice.welcome sent. */
function lastSent(client: WelcomeTestClient): unknown {
    const calls = client.sendStateEvent.mock.calls.filter((call) => call[1] === "io.lattice.welcome");
    return calls[calls.length - 1]?.[2];
}

describe("Space settings → Welcome screen", () => {
    let client: WelcomeTestClient;

    beforeEach(() => {
        client = new WelcomeTestClient();
        client.addRoom(SPACE, { space: true });
        client.setState(SPACE, EventType.RoomPowerLevels, { users: { [ME]: 100 }, state_default: 50 });
        client.hierarchy = CHANNELS.map(({ roomId, name }) => ({ room_id: roomId, name })) as typeof client.hierarchy;
        for (const { roomId } of CHANNELS) client.addChild(SPACE, roomId);
        client.setState(SPACE, "io.lattice.welcome", CONTENT);
    });

    afterEach(() => {
        vi.mocked(showWelcomeDialog).mockReset();
    });

    describe("hasWelcomeTab", () => {
        const has = (): boolean => hasWelcomeTab(client.asClient, client.getRoom(SPACE)!);

        it("is there for those the power levels let send io.lattice.welcome", () => {
            expect(has()).toBe(true);
        });

        it("is not there for those they do not, state_default or events deciding", () => {
            client.setState(SPACE, EventType.RoomPowerLevels, { users: { [ME]: 0 }, state_default: 50 });
            expect(has()).toBe(false);
            client.setState(SPACE, EventType.RoomPowerLevels, {
                users: { [ME]: 50 },
                state_default: 50,
                events: { "io.lattice.welcome": 100 },
            });
            expect(has()).toBe(false);
            client.setState(SPACE, EventType.RoomPowerLevels, {
                users: { [ME]: 50 },
                state_default: 100,
                events: { "io.lattice.welcome": 50 },
            });
            expect(has()).toBe(true);
        });

        it("is not in the settings of a room that is not a space", () => {
            client.addRoom("!room:example.org");
            client.setState("!room:example.org", EventType.RoomPowerLevels, { users: { [ME]: 100 } });
            expect(hasWelcomeTab(client.asClient, client.getRoom("!room:example.org")!)).toBe(false);
        });

        it("is not there, rather than failing, where the space cannot be looked at", () => {
            const broken = { getSafeUserId: vi.fn(() => ME) } as unknown as MatrixClient;
            const space = { isSpaceRoom: () => true, roomId: SPACE } as never;
            expect(hasWelcomeTab(broken, space)).toBe(false);
        });
    });

    const renderTab = async (): Promise<void> => {
        render(<WelcomeSettingsTab client={client.asClient} space={client.getRoom(SPACE)!} />);
        // The names of the channels come from the space's hierarchy
        await vi.waitFor(() => expect(screen.getAllByRole("option", { name: "#tides" }).length).toBeGreaterThan(0));
    };

    const rows = (): HTMLElement[] => within(screen.getByRole("list")).getAllByRole("listitem");

    it("shows the space's welcome screen to edit", async () => {
        await renderTab();
        expect(screen.getByRole("heading", { name: "Welcome screen" })).toBeInTheDocument();
        expect(screen.getByRole("switch", { name: "Show a welcome screen to new members" })).toBeChecked();
        expect(screen.getByRole("textbox", { name: "Description" })).toHaveValue(CONTENT.description);
        expect(
            rows()
                .map((row) => within(row).getByRole("combobox"))
                .map((c) => (c as HTMLSelectElement).value),
        ).toEqual([RULES, HELLO]);
        expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    });

    it("edits, reorders and saves the whole event, keeping the fields it does not know", async () => {
        const user = userEvent.setup();
        await renderTab();
        fireEvent.change(screen.getByRole("textbox", { name: "Description" }), {
            target: { value: "Welcome aboard.\nSay hi first." },
        });
        await user.click(screen.getByRole("button", { name: "Add channel" }));
        expect(rows()).toHaveLength(3);
        await user.selectOptions(screen.getByRole("combobox", { name: "Channel 3" }), "!tides:example.org");
        const title3 = screen.getByRole("textbox", { name: "Title of channel 3" });
        expect(title3).toHaveValue("tides");
        await user.clear(title3);
        await user.type(title3, "Check the tides");
        fireEvent.change(screen.getByRole("textbox", { name: "Emoji of channel 3" }), { target: { value: "🌊" } });
        await user.click(screen.getByRole("button", { name: "Move channel 3 up" }));
        await user.click(screen.getByRole("button", { name: "Remove channel 1" }));
        await user.click(screen.getByRole("button", { name: "Save" }));
        await vi.waitFor(() =>
            expect(lastSent(client)).toEqual({
                "enabled": true,
                "description": "Welcome aboard.\nSay hi first.",
                "org.example.banner": "mxc://example.org/banner",
                "channels": [
                    { room_id: "!tides:example.org", title: "Check the tides", emoji: "🌊" },
                    { room_id: HELLO, title: "Say hello" },
                ],
            }),
        );
        expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    });

    it("keeps an entry's unknown fields when it is edited and the switch is turned off", async () => {
        const user = userEvent.setup();
        await renderTab();
        await user.click(screen.getByRole("switch", { name: "Show a welcome screen to new members" }));
        await user.type(screen.getByRole("textbox", { name: "Title of channel 1" }), " first");
        await user.click(screen.getByRole("button", { name: "Save" }));
        await vi.waitFor(() =>
            expect(lastSent(client)).toMatchObject({
                enabled: false,
                description: CONTENT.description,
                channels: [
                    { "room_id": RULES, "title": "Read the rules first", "emoji": "📜", "org.example.colour": "teal" },
                    { room_id: HELLO, title: "Say hello" },
                ],
            }),
        );
    });

    it("stops at five channels and at the limits of the texts", async () => {
        const user = userEvent.setup();
        await renderTab();
        for (let i = 0; i < 3; i++) await user.click(screen.getByRole("button", { name: "Add channel" }));
        expect(rows()).toHaveLength(5);
        expect(screen.getByText("5/5")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Add channel" })).toHaveAttribute("aria-disabled", "true");

        fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "x".repeat(301) } });
        expect(screen.getByText("301/300")).toBeInTheDocument();
        expect(screen.getByText("A description has 300 characters at most.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
        fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "x".repeat(300) } });
        expect(screen.getByRole("button", { name: "Save" })).not.toHaveAttribute("aria-disabled", "true");

        fireEvent.change(screen.getByRole("textbox", { name: "Title of channel 2" }), {
            target: { value: "t".repeat(41) },
        });
        expect(screen.getByText("41/40")).toBeInTheDocument();
        expect(screen.getByText("A title has 40 characters at most.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    });

    it("throws the changes away on Cancel", async () => {
        const user = userEvent.setup();
        await renderTab();
        await user.click(screen.getByRole("button", { name: "Remove channel 1" }));
        fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "Draft" } });
        await user.click(screen.getByRole("button", { name: "Cancel" }));
        expect(screen.getByRole("textbox", { name: "Description" })).toHaveValue(CONTENT.description);
        expect(rows()).toHaveLength(2);
        expect(client.sendStateEvent).not.toHaveBeenCalledWith(SPACE, "io.lattice.welcome", expect.anything(), "");
    });

    it("previews the real welcome screen with the values that are not saved", async () => {
        const user = userEvent.setup();
        await renderTab();
        fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "Draft" } });
        await user.click(screen.getByRole("button", { name: "Preview" }));
        expect(showWelcomeDialog).toHaveBeenCalledWith(
            client.asClient,
            client.getRoom(SPACE),
            expect.objectContaining({ enabled: true, description: "Draft" }),
        );
    });
});
