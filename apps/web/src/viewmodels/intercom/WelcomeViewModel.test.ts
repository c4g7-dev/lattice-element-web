/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { EventType, MatrixError, RoomType } from "matrix-js-sdk/src/matrix";

import { WelcomeViewModel } from "./WelcomeViewModel";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { parseWelcome } from "../../intercom/welcome/LatticeWelcome";
import { WelcomeTestClient } from "../../test/test-utils/welcome";

const SPACE = "!harbour:example.org";
const RULES = "!rules:example.org";
const HELLO = "!hello:example.org";
const DECK = "!deck:example.org";
const GONE = "!gone:example.org";

const WELCOME = {
    enabled: true,
    description: "A harbour for people who build weather stations.",
    channels: [
        { room_id: RULES, title: "Read the rules", emoji: "📜" },
        { room_id: GONE, title: "Not a child" },
        { room_id: HELLO, title: "Say hello", emoji: "👋" },
        { room_id: DECK, title: "Hang out on deck" },
    ],
};

const flush = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe("WelcomeViewModel", () => {
    let client: WelcomeTestClient;
    let onFinished: Mock<() => void>;
    let vm: WelcomeViewModel;

    beforeEach(() => {
        client = new WelcomeTestClient();
        client.addRoom(SPACE, { space: true });
        client.setName(SPACE, "Weather Harbour");
        client.addChild(SPACE, RULES, ["example.org"]);
        client.addChild(SPACE, HELLO, ["example.org", "example.com"]);
        client.addChild(SPACE, DECK);
        client.setState(SPACE, "io.lattice.welcome", WELCOME);
        // The user is in #rules; #hello and the voice channel only the server knows
        client.addRoom(RULES);
        client.setName(RULES, "rules");
        client.hierarchy = [
            { room_id: SPACE, name: "Weather Harbour" },
            { room_id: HELLO, name: "hello" },
            { room_id: DECK, name: "Deck", room_type: RoomType.ElementVideo },
        ] as typeof client.hierarchy;
        onFinished = vi.fn<() => void>();
        vi.spyOn(defaultDispatcher, "dispatch").mockImplementation(() => {});
    });

    afterEach(() => {
        vm?.dispose();
        vi.restoreAllMocks();
    });

    const make = (welcome?: ReturnType<typeof parseWelcome>): WelcomeViewModel =>
        (vm = new WelcomeViewModel({ client: client.asClient, spaceId: SPACE, welcome, onFinished }));

    it("shows the space, its description and the channels that are children of the space", async () => {
        make();
        await flush();
        const snapshot = vm.getSnapshot();
        expect(snapshot.spaceName).toBe("Weather Harbour");
        expect(snapshot.description).toBe(WELCOME.description);
        expect(snapshot.channels).toEqual([
            {
                roomId: RULES,
                title: "Read the rules",
                emoji: "📜",
                kind: "text",
                name: "rules",
                joining: false,
                error: undefined,
            },
            {
                roomId: HELLO,
                title: "Say hello",
                emoji: "👋",
                kind: "text",
                name: "hello",
                joining: false,
                error: undefined,
            },
            {
                roomId: DECK,
                title: "Hang out on deck",
                emoji: undefined,
                kind: "voice",
                name: "Deck",
                joining: false,
                error: undefined,
            },
        ]);
        expect(client.getRoomHierarchy).toHaveBeenCalledWith(SPACE, 100, 1);
    });

    it("leaves the names of rooms it does not know out where the hierarchy cannot be had", async () => {
        client.getRoomHierarchy.mockRejectedValueOnce(new Error("offline"));
        make();
        await flush();
        expect(vm.getSnapshot().channels.map((c) => c.name)).toEqual(["rules", undefined, undefined]);
    });

    it("opens a channel the user is in, and is done", () => {
        make();
        vm.onOpenChannel(RULES);
        expect(client.joinRoom).not.toHaveBeenCalled();
        expect(defaultDispatcher.dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, room_id: RULES }),
        );
        expect(onFinished).toHaveBeenCalled();
    });

    it("joins a channel through the via of the space's m.space.child, then opens it", async () => {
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
        make();
        vm.onOpenChannel(HELLO);
        expect(client.joinRoom).toHaveBeenCalledWith(HELLO, { viaServers: ["example.org", "example.com"] });
        expect(vm.getSnapshot().channels[1].joining).toBe(true);
        // A second click while it is joined does nothing
        vm.onOpenChannel(HELLO);
        expect(client.joinRoom).toHaveBeenCalledTimes(1);
        finishJoin();
        await flush();
        expect(defaultDispatcher.dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.JoinRoomReady, roomId: HELLO, metricsTrigger: "SpaceHierarchy" }),
        );
        expect(defaultDispatcher.dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom, room_id: HELLO }),
        );
        expect(onFinished).toHaveBeenCalled();
    });

    it("shows why a channel could not be joined under its row, and stays open", async () => {
        client.joinRoom.mockRejectedValueOnce(
            new MatrixError({ errcode: "M_FORBIDDEN", error: "You are not invited to this room." }, 403),
        );
        make();
        vm.onOpenChannel(HELLO);
        await flush();
        const hello = vm.getSnapshot().channels[1];
        expect(hello.joining).toBe(false);
        expect(hello.error).toBe("This channel could not be joined: You are not invited to this room.");
        expect(onFinished).not.toHaveBeenCalled();
        expect(defaultDispatcher.dispatch).not.toHaveBeenCalledWith(
            expect.objectContaining({ action: Action.ViewRoom }),
        );

        // Trying again clears it; an error without the server's words says to try again
        client.joinRoom.mockRejectedValueOnce(new Error("network"));
        vm.onOpenChannel(HELLO);
        expect(vm.getSnapshot().channels[1].error).toBeUndefined();
        await flush();
        expect(vm.getSnapshot().channels[1].error).toBe("This channel could not be joined. Try again.");
    });

    it("is put away with Got it", () => {
        make();
        vm.onDismiss();
        expect(onFinished).toHaveBeenCalledTimes(1);
    });

    it("shows values that are not saved, although they are off, for the editor's preview", async () => {
        const draft = parseWelcome({
            enabled: false,
            description: "Draft",
            channels: [{ room_id: DECK, title: "Deck" }],
        });
        make(draft);
        await flush();
        expect(vm.getSnapshot().description).toBe("Draft");
        expect(vm.getSnapshot().channels.map((c) => c.title)).toEqual(["Deck"]);
    });

    it("draws the space's picture from its avatar", () => {
        client.setState(SPACE, EventType.RoomAvatar, { url: "mxc://example.org/harbour" });
        make();
        expect(vm.getSnapshot().spaceAvatarUrl).toContain("harbour");
    });
});
