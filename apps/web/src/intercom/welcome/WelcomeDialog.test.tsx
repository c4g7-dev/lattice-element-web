/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { render, screen, within } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { MatrixError, RoomType } from "matrix-js-sdk/src/matrix";

import { WelcomeDialog } from "./WelcomeDialog";
import MatrixClientContext from "../../contexts/MatrixClientContext";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { WelcomeTestClient } from "../../test/test-utils/welcome";

const SPACE = "!harbour:example.org";
const RULES = "!rules:example.org";
const HELLO = "!hello:example.org";
const DECK = "!deck:example.org";

describe("WelcomeDialog", () => {
    let client: WelcomeTestClient;
    let onFinished: Mock<() => void>;

    beforeEach(() => {
        client = new WelcomeTestClient();
        client.addRoom(SPACE, { space: true });
        client.setName(SPACE, "Weather Harbour");
        for (const roomId of [RULES, HELLO, DECK]) client.addChild(SPACE, roomId, ["example.org"]);
        client.setState(SPACE, "io.lattice.welcome", {
            enabled: true,
            description: "A harbour for people who build weather stations.\nSay hi, then show us yours.",
            channels: [
                { room_id: RULES, title: "Read the rules", emoji: "📜" },
                { room_id: HELLO, title: "Say hello", emoji: "👋" },
                { room_id: DECK, title: "Hang out on deck" },
            ],
        });
        client.addRoom(RULES);
        client.setName(RULES, "rules");
        client.hierarchy = [
            { room_id: HELLO, name: "hello" },
            { room_id: DECK, name: "Deck", room_type: RoomType.ElementVideo },
        ] as typeof client.hierarchy;
        onFinished = vi.fn<() => void>();
        vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const renderDialog = (): void => {
        render(
            <MatrixClientContext.Provider value={client.asClient}>
                <WelcomeDialog client={client.asClient} space={client.getRoom(SPACE)!} onFinished={onFinished} />
            </MatrixClientContext.Provider>,
        );
    };

    const row = (name: RegExp): HTMLElement => screen.getByRole("button", { name });

    it("is a dialog named for the space, with its description and a row per channel", async () => {
        renderDialog();
        const dialog = screen.getByRole("dialog", { name: "Welcome to Weather Harbour!" });
        expect(dialog).toHaveClass("mx_IntercomWelcomeDialog");
        expect(within(dialog).getByRole("heading", { level: 2, name: "Welcome to Weather Harbour!" })).toBeVisible();
        expect(within(dialog).getByText(/Say hi, then show us yours/)).toBeVisible();
        expect(within(dialog).getByRole("heading", { level: 3, name: "Get started" })).toBeVisible();
        await screen.findByText("#hello");
        expect(
            within(within(dialog).getByRole("list"))
                .getAllByRole("button")
                .map((button) => button.textContent),
        ).toEqual(["📜Read the rules#rules", "👋Say hello#hello", "Hang out on deckDeck · Voice channel"]);
        expect(row(/Read the rules/)).toHaveFocus();
    });

    it("opens a channel the user is in", async () => {
        renderDialog();
        await userEvent.click(row(/Read the rules/));
        expect(client.joinRoom).not.toHaveBeenCalled();
        expect(defaultDispatcher.dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, room_id: RULES }),
        );
        expect(onFinished).toHaveBeenCalled();
    });

    it("joins a channel the user is not in, with a spinner in its row, then opens it", async () => {
        let finishJoin!: () => void;
        client.joinRoom.mockImplementationOnce(
            (roomId) =>
                new Promise((resolve) => {
                    finishJoin = () => {
                        client.addRoom(roomId);
                        resolve(client.getRoom(roomId)!);
                    };
                }),
        );
        renderDialog();
        await userEvent.click(row(/Say hello/));
        expect(client.joinRoom).toHaveBeenCalledWith(HELLO, { viaServers: ["example.org"] });
        expect(row(/Say hello/)).toHaveAttribute("aria-busy", "true");
        expect(within(row(/Say hello/)).getByRole("img", { name: "Joining…" })).toBeInTheDocument();
        expect(onFinished).not.toHaveBeenCalled();
        finishJoin();
        await vi.waitFor(() => expect(onFinished).toHaveBeenCalled());
        expect(defaultDispatcher.dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, room_id: HELLO }),
        );
    });

    it("shows why a channel could not be joined under its row, and stays open", async () => {
        client.joinRoom.mockRejectedValueOnce(
            new MatrixError({ errcode: "M_FORBIDDEN", error: "You are not invited to this room." }, 403),
        );
        renderDialog();
        await userEvent.click(row(/Hang out on deck/));
        const alert = await screen.findByRole("alert");
        expect(alert).toHaveTextContent("This channel could not be joined: You are not invited to this room.");
        expect(row(/Hang out on deck/).closest("li")).toContainElement(alert);
        expect(row(/Hang out on deck/)).toHaveAttribute("aria-busy", "false");
        expect(onFinished).not.toHaveBeenCalled();
        expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("is put away with Escape, Got it and Close", async () => {
        renderDialog();
        await userEvent.keyboard("{Escape}");
        await userEvent.click(screen.getByRole("button", { name: "Got it" }));
        await userEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
        expect(onFinished).toHaveBeenCalledTimes(3);
    });
});
