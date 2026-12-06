/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { RoomType } from "matrix-js-sdk/src/matrix";

import { WelcomeSettingsViewModel } from "./WelcomeSettingsViewModel";
import { WelcomeTestClient } from "../../test/test-utils/welcome";
import { type LatticeWelcome } from "../../intercom/welcome/LatticeWelcome";

const SPACE = "!harbour:example.org";
const RULES = "!rules:example.org";
const HELLO = "!hello:example.org";
const BUILDS = "!builds:example.org";
const DECK = "!deck:example.org";
const FORECASTS = "!forecasts:example.org";
const ANNEX = "!annex:example.org";

const CONTENT = {
    "enabled": true,
    "description": "A harbour for people who build weather stations.",
    "org.example.banner": "mxc://example.org/banner",
    "channels": [
        { "room_id": RULES, "title": "Read the rules", "emoji": "📜", "org.example.colour": "teal" },
        { room_id: HELLO, title: "Say hello" },
    ],
};

const flush = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
};

/** The content of the last io.lattice.welcome the view model sent. */
function lastSent(client: WelcomeTestClient): unknown {
    const calls = client.sendStateEvent.mock.calls.filter((call) => call[1] === "io.lattice.welcome");
    return calls[calls.length - 1]?.[2];
}

describe("WelcomeSettingsViewModel", () => {
    let client: WelcomeTestClient;
    let onPreview: Mock<(welcome: LatticeWelcome) => void>;
    let vm: WelcomeSettingsViewModel;

    beforeEach(async () => {
        client = new WelcomeTestClient();
        client.addRoom(SPACE, { space: true });
        for (const roomId of [RULES, HELLO, BUILDS, DECK, FORECASTS, ANNEX]) client.addChild(SPACE, roomId);
        client.addRoom(RULES);
        client.setName(RULES, "rules");
        client.addRoom(ANNEX, { space: true });
        client.setName(ANNEX, "Annex");
        client.hierarchy = [
            { room_id: HELLO, name: "hello" },
            { room_id: BUILDS, name: "builds" },
            { room_id: DECK, name: "Deck", room_type: RoomType.UnstableCall },
            { room_id: FORECASTS, name: "forecasts" },
        ] as typeof client.hierarchy;
        client.setState(SPACE, "io.lattice.welcome", CONTENT);
        onPreview = vi.fn<(welcome: LatticeWelcome) => void>();
        vm = new WelcomeSettingsViewModel({ client: client.asClient, spaceId: SPACE, onPreview });
        await flush();
    });

    afterEach(() => {
        vm.dispose();
    });

    const snapshot = () => vm.getSnapshot();
    const keyOf = (roomId: string): string => snapshot().channels.find((c) => c.roomId === roomId)!.key;

    it("shows the space's welcome screen, and its channels to pick, subspaces left out", () => {
        expect(snapshot()).toMatchObject({
            enabled: true,
            description: CONTENT.description,
            descriptionLength: 48,
            limits: { description: 300, title: 40, emoji: 8, channels: 5 },
            dirty: false,
            canSave: true,
            canAddChannel: true,
            canPreview: true,
        });
        expect(
            snapshot().channels.map(({ roomId, title, emoji, notInSpace }) => [roomId, title, emoji, notInSpace]),
        ).toEqual([
            [RULES, "Read the rules", "📜", false],
            [HELLO, "Say hello", "", false],
        ]);
        expect(snapshot().options).toEqual([
            { roomId: BUILDS, name: "builds", kind: "text" },
            { roomId: FORECASTS, name: "forecasts", kind: "text" },
            { roomId: HELLO, name: "hello", kind: "text" },
            { roomId: RULES, name: "rules", kind: "text" },
            { roomId: DECK, name: "Deck", kind: "voice" },
        ]);
    });

    it("starts empty and off for a space without a welcome screen", async () => {
        vm.dispose();
        client.setState(SPACE, "io.lattice.welcome", {});
        vm = new WelcomeSettingsViewModel({ client: client.asClient, spaceId: SPACE, onPreview });
        expect(snapshot()).toMatchObject({ enabled: false, description: "", channels: [], canPreview: false });
    });

    describe("editing", () => {
        it("turns it on and off, and edits the description, which becomes a change to save", () => {
            vm.setEnabled(false);
            expect(snapshot()).toMatchObject({ enabled: false, dirty: true });
            vm.setEnabled(true);
            expect(snapshot().dirty).toBe(false);
            vm.setDescription("  Welcome aboard!  ");
            expect(snapshot()).toMatchObject({
                description: "  Welcome aboard!  ",
                descriptionLength: 15,
                dirty: true,
            });
        });

        it("adds the first channel that is not in the list, titled after its name", () => {
            vm.addChannel();
            const added = snapshot().channels[2];
            expect(added).toMatchObject({ roomId: BUILDS, title: "builds", emoji: "" });
            vm.addChannel();
            expect(snapshot().channels.map((c) => c.roomId)).toEqual([RULES, HELLO, BUILDS, FORECASTS]);
        });

        it("picks another channel for a row, its title following where it was the channel's name", () => {
            vm.addChannel();
            const key = snapshot().channels[2].key;
            vm.setChannelRoom(key, DECK);
            expect(snapshot().channels[2]).toMatchObject({ roomId: DECK, title: "Deck" });
            vm.setChannelTitle(key, "Hang out on deck");
            vm.setChannelRoom(key, FORECASTS);
            expect(snapshot().channels[2]).toMatchObject({ roomId: FORECASTS, title: "Hang out on deck" });
        });

        it("does not pick a channel another row has", () => {
            vm.setChannelRoom(keyOf(HELLO), RULES);
            expect(snapshot().channels.map((c) => c.roomId)).toEqual([RULES, HELLO]);
        });

        it("moves channels up and down, and removes them", () => {
            vm.addChannel();
            vm.moveChannel(keyOf(BUILDS), 0);
            expect(snapshot().channels.map((c) => c.roomId)).toEqual([BUILDS, RULES, HELLO]);
            vm.moveChannel(keyOf(BUILDS), 5);
            expect(snapshot().channels.map((c) => c.roomId)).toEqual([RULES, HELLO, BUILDS]);
            vm.moveChannel(keyOf(RULES), 1);
            expect(snapshot().channels.map((c) => c.roomId)).toEqual([HELLO, RULES, BUILDS]);
            vm.removeChannel(keyOf(RULES));
            expect(snapshot().channels.map((c) => c.roomId)).toEqual([HELLO, BUILDS]);
        });

        it("keeps a row's key while it is moved and edited", () => {
            const key = keyOf(HELLO);
            vm.moveChannel(key, 0);
            vm.setChannelTitle(key, "Hi");
            expect(snapshot().channels[0]).toMatchObject({ key, roomId: HELLO, title: "Hi" });
        });
    });

    describe("limits", () => {
        it("adds no more than 5 channels", () => {
            vm.addChannel();
            vm.addChannel();
            vm.addChannel();
            expect(snapshot().channels).toHaveLength(5);
            expect(snapshot().canAddChannel).toBe(false);
            vm.addChannel();
            expect(snapshot().channels).toHaveLength(5);
        });

        it("adds none once every channel of the space is in the list", () => {
            vm.removeChannel(keyOf(RULES));
            vm.removeChannel(keyOf(HELLO));
            client.addChild(SPACE, BUILDS, []);
            client.addChild(SPACE, DECK, []);
            client.addChild(SPACE, FORECASTS, []);
            vm.addChannel();
            vm.addChannel();
            vm.addChannel();
            expect(snapshot().channels.map((c) => c.roomId)).toEqual([HELLO, RULES]);
            expect(snapshot().canAddChannel).toBe(false);
        });

        it("counts the description and stops a save over 300 characters", () => {
            vm.setDescription("🌧".repeat(300));
            expect(snapshot()).toMatchObject({ descriptionLength: 300, canSave: true });
            vm.setDescription("🌧".repeat(301));
            expect(snapshot()).toMatchObject({ descriptionLength: 301, canSave: false });
        });

        it("needs a title of 1 to 40 characters", () => {
            const key = keyOf(HELLO);
            vm.setChannelTitle(key, "   ");
            expect(snapshot().channels[1]).toMatchObject({ titleLength: 0, titleProblem: "empty" });
            expect(snapshot().canSave).toBe(false);
            vm.setChannelTitle(key, "t".repeat(41));
            expect(snapshot().channels[1]).toMatchObject({ titleLength: 41, titleProblem: "too_long" });
            vm.setChannelTitle(key, ` ${"t".repeat(40)} `);
            expect(snapshot().channels[1]).toMatchObject({ titleLength: 40, titleProblem: undefined });
            expect(snapshot().canSave).toBe(true);
        });

        it("takes an emoji of at most 8 characters", () => {
            const key = keyOf(HELLO);
            vm.setChannelEmoji(key, "👨‍👩‍👧‍👦");
            expect(snapshot().channels[1].emojiTooLong).toBe(false);
            vm.setChannelEmoji(key, "123456789");
            expect(snapshot()).toMatchObject({ canSave: false });
            expect(snapshot().channels[1].emojiTooLong).toBe(true);
        });

        it("marks a channel whose room is not in the space any more", () => {
            client.addChild(SPACE, HELLO, []);
            expect(snapshot().channels[1].notInSpace).toBe(true);
            expect(snapshot().options.map((o) => o.roomId)).not.toContain(HELLO);
        });
    });

    describe("saving", () => {
        it("writes the whole event, keeping the fields it does not know", async () => {
            vm.setDescription("Welcome aboard.\nSay hi.");
            vm.setChannelTitle(keyOf(RULES), "Rules first");
            vm.setChannelEmoji(keyOf(HELLO), " 👋 ");
            vm.addChannel();
            vm.moveChannel(keyOf(BUILDS), 0);
            vm.save();
            await flush();
            expect(lastSent(client)).toEqual({
                "enabled": true,
                "description": "Welcome aboard.\nSay hi.",
                "org.example.banner": "mxc://example.org/banner",
                "channels": [
                    { room_id: BUILDS, title: "builds" },
                    { "room_id": RULES, "title": "Rules first", "emoji": "📜", "org.example.colour": "teal" },
                    { room_id: HELLO, title: "Say hello", emoji: "👋" },
                ],
            });
            expect(snapshot()).toMatchObject({ dirty: false, saving: false, saveFailed: false });
        });

        it("keeps what somebody else added meanwhile to the event", async () => {
            client.setState(SPACE, "io.lattice.welcome", { ...CONTENT, "org.example.later": 1 });
            vm.setEnabled(false);
            vm.save();
            await flush();
            expect(lastSent(client)).toMatchObject({ "enabled": false, "org.example.later": 1 });
        });

        it("turns it off without losing the rest", async () => {
            vm.setEnabled(false);
            vm.save();
            await flush();
            expect(lastSent(client)).toMatchObject({
                enabled: false,
                description: CONTENT.description,
                channels: [expect.objectContaining({ room_id: RULES }), expect.objectContaining({ room_id: HELLO })],
            });
        });

        it("notes the space as seen for whoever saved it", async () => {
            vm.setDescription("New");
            vm.save();
            await flush();
            expect(client.getAccountData("io.lattice.welcome_seen")?.getContent()).toEqual({
                spaces: { [SPACE]: expect.any(Number) },
            });
        });

        it("says when saving failed, and keeps the changes", async () => {
            client.sendStateEvent.mockRejectedValueOnce(new Error("forbidden"));
            vm.setDescription("New");
            vm.save();
            await flush();
            expect(snapshot()).toMatchObject({ saveFailed: true, dirty: true, description: "New", saving: false });
            vm.setDescription("Newer");
            expect(snapshot().saveFailed).toBe(false);
        });

        it("does not save what breaks the rules", async () => {
            vm.setChannelTitle(keyOf(HELLO), "");
            vm.save();
            await flush();
            expect(client.sendStateEvent).not.toHaveBeenCalledWith(SPACE, "io.lattice.welcome", expect.anything(), "");
        });
    });

    it("throws the changes away on Cancel", () => {
        vm.setEnabled(false);
        vm.setDescription("Draft");
        vm.removeChannel(keyOf(RULES));
        vm.cancel();
        expect(snapshot()).toMatchObject({ enabled: true, description: CONTENT.description, dirty: false });
        expect(snapshot().channels.map((c) => c.roomId)).toEqual([RULES, HELLO]);
    });

    it("follows the space while nothing is changed, and keeps the changes otherwise", () => {
        client.setState(SPACE, "io.lattice.welcome", { ...CONTENT, description: "From elsewhere" });
        expect(snapshot()).toMatchObject({ description: "From elsewhere", dirty: false });
        vm.setDescription("Mine");
        client.setState(SPACE, "io.lattice.welcome", { ...CONTENT, description: "Again from elsewhere" });
        expect(snapshot()).toMatchObject({ description: "Mine", dirty: true });
    });

    it("previews the values that are not saved, although it is off", () => {
        vm.setEnabled(false);
        vm.setDescription("Draft");
        vm.setChannelTitle(keyOf(HELLO), "");
        vm.preview();
        expect(onPreview).toHaveBeenCalledWith({
            enabled: false,
            description: "Draft",
            channels: [expect.objectContaining({ roomId: RULES, title: "Read the rules", emoji: "📜" })],
        });
    });
});
