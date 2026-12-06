/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { beforeEach, describe, expect, it } from "vitest";

import {
    characterCount,
    childRoomIds,
    childVia,
    cleanDescription,
    MAX_DESCRIPTION_LENGTH,
    parseWelcome,
    readWelcome,
    welcomeChannelEntry,
    welcomeContent,
    welcomeToShow,
} from "./LatticeWelcome";
import { WelcomeTestClient } from "../../test/test-utils/welcome";

const SPACE = "!space:example.org";
const RULES = "!rules:example.org";
const HELLO = "!hello:example.org";
const BUILDS = "!builds:example.org";

const EXAMPLE = {
    enabled: true,
    description: "A harbour for people who build weather stations. Say hi, then show us yours.",
    channels: [
        { room_id: RULES, title: "Read the rules", emoji: "📜" },
        { room_id: HELLO, title: "Say hello", emoji: "👋" },
        { room_id: BUILDS, title: "Show your station" },
    ],
};

const channel = (room_id: string, title = "A channel", extra: object = {}): object => ({ room_id, title, ...extra });

describe("parseWelcome", () => {
    it("reads the spec's example", () => {
        const welcome = parseWelcome(EXAMPLE);
        expect(welcome.enabled).toBe(true);
        expect(welcome.description).toBe(EXAMPLE.description);
        expect(welcome.channels.map(({ roomId, title, emoji }) => ({ roomId, title, emoji }))).toEqual([
            { roomId: RULES, title: "Read the rules", emoji: "📜" },
            { roomId: HELLO, title: "Say hello", emoji: "👋" },
            { roomId: BUILDS, title: "Show your station", emoji: undefined },
        ]);
    });

    it("is off and empty for a missing or invalid content", () => {
        for (const content of [undefined, null, "welcome", 42, [], { channels: "none" }]) {
            expect(parseWelcome(content)).toEqual({ enabled: false, description: undefined, channels: [] });
        }
    });

    it("is on only where enabled is true", () => {
        for (const enabled of [undefined, false, "true", 1, null, {}]) {
            expect(parseWelcome({ ...EXAMPLE, enabled }).enabled).toBe(false);
        }
        expect(parseWelcome({ ...EXAMPLE, enabled: true }).enabled).toBe(true);
    });

    it("keeps the rest when it is off, so that it comes back as it was", () => {
        const welcome = parseWelcome({ ...EXAMPLE, enabled: false });
        expect(welcome.description).toBe(EXAMPLE.description);
        expect(welcome.channels).toHaveLength(3);
    });

    describe("the description", () => {
        it("is trimmed, keeps its line breaks and is plain text", () => {
            expect(parseWelcome({ description: "  Hello\n\n<b>there</b> **you**  \n" }).description).toBe(
                "Hello\n\n<b>there</b> **you**",
            );
        });

        it("is none where it is empty, blank or not a string", () => {
            for (const description of ["", "   \n ", 42, null, ["text"]]) {
                expect(parseWelcome({ description }).description).toBeUndefined();
            }
        });

        it("is cut at 300 characters, the last of them …", () => {
            const exact = "a".repeat(MAX_DESCRIPTION_LENGTH);
            expect(parseWelcome({ description: exact }).description).toBe(exact);
            const long = parseWelcome({ description: "b".repeat(301) }).description!;
            expect(characterCount(long)).toBe(300);
            expect(long).toBe("b".repeat(299) + "…");
        });

        it("counts an emoji as one character and never cuts one in half", () => {
            const emojis = "🌧".repeat(300);
            expect(cleanDescription(emojis)).toBe(emojis);
            const cut = cleanDescription("🌧".repeat(310))!;
            expect(cut).toBe("🌧".repeat(299) + "…");
        });

        it("is trimmed before it is measured", () => {
            const text = "c".repeat(300);
            expect(cleanDescription(`   ${text}   `)).toBe(text);
        });
    });

    describe("the channels", () => {
        it("drops entries whose room_id does not start with !", () => {
            const welcome = parseWelcome({
                channels: [
                    channel("#alias:example.org"),
                    channel("rules:example.org"),
                    channel("!"),
                    { title: "No room" },
                    { room_id: 42, title: "A number" },
                    channel(HELLO),
                ],
            });
            expect(welcome.channels.map((c) => c.roomId)).toEqual([HELLO]);
        });

        it("drops entries without a title of 1 to 40 characters after trimming", () => {
            const welcome = parseWelcome({
                channels: [
                    channel("!a:x", ""),
                    channel("!b:x", "   "),
                    channel("!c:x", "d".repeat(41)),
                    { room_id: "!d:x" },
                    { room_id: "!e:x", title: 7 },
                    channel("!f:x", "  Say hello  "),
                    channel("!g:x", "e".repeat(40)),
                ],
            });
            expect(welcome.channels.map((c) => [c.roomId, c.title])).toEqual([
                ["!f:x", "Say hello"],
                ["!g:x", "e".repeat(40)],
            ]);
        });

        it("drops entries that are not objects", () => {
            expect(parseWelcome({ channels: [null, "!a:x", [channel("!b:x")], 3] }).channels).toEqual([]);
        });

        it("keeps the first entry for a room", () => {
            const welcome = parseWelcome({
                channels: [channel(HELLO, "First"), channel(RULES, "Rules"), channel(HELLO, "Second")],
            });
            expect(welcome.channels.map((c) => c.title)).toEqual(["First", "Rules"]);
        });

        it("lets an invalid entry for a room leave the place to a valid one after it", () => {
            const welcome = parseWelcome({ channels: [channel(HELLO, ""), channel(HELLO, "Valid")] });
            expect(welcome.channels.map((c) => c.title)).toEqual(["Valid"]);
        });

        it("keeps the first 5 valid entries", () => {
            const welcome = parseWelcome({
                channels: [
                    channel("!bad", ""),
                    ...["!1:x", "!2:x", "!3:x", "!4:x", "!5:x", "!6:x", "!7:x"].map((id) => channel(id)),
                ],
            });
            expect(welcome.channels.map((c) => c.roomId)).toEqual(["!1:x", "!2:x", "!3:x", "!4:x", "!5:x"]);
        });

        it("takes an emoji of at most 8 characters, and otherwise keeps the channel without one", () => {
            const family = "👨‍👩‍👧‍👦"; // 7 code points, 11 UTF-16 units
            const welcome = parseWelcome({
                channels: [
                    channel("!a:x", "Wave", { emoji: " 👋 " }),
                    channel("!b:x", "Family", { emoji: family }),
                    channel("!c:x", "Eight", { emoji: "12345678" }),
                    channel("!d:x", "Nine", { emoji: "123456789" }),
                    channel("!e:x", "Empty", { emoji: "  " }),
                ],
            });
            expect(welcome.channels.map((c) => [c.title, c.emoji])).toEqual([
                ["Wave", "👋"],
                ["Family", family],
                ["Eight", "12345678"],
                ["Nine", undefined],
                ["Empty", undefined],
            ]);
            const odd = parseWelcome({
                channels: [channel("!f:x", "Number", { emoji: 7 }), channel("!g:x", "Null", { emoji: null })],
            });
            expect(odd.channels.map((c) => [c.title, c.emoji])).toEqual([
                ["Number", undefined],
                ["Null", undefined],
            ]);
        });

        it("keeps the entry as it was, unknown fields included", () => {
            const entry = { "room_id": HELLO, "title": "Hello", "org.example.colour": "teal" };
            expect(parseWelcome({ channels: [entry] }).channels[0].raw).toBe(entry);
        });
    });
});

describe("writing io.lattice.welcome", () => {
    it("keeps the unknown fields of the content and of each entry", () => {
        const previous = {
            "enabled": false,
            "description": "Old",
            "org.example.banner": "mxc://example.org/banner",
            "channels": [{ "room_id": HELLO, "title": "Hello", "org.example.colour": "teal" }],
        };
        const welcome = parseWelcome(previous);
        welcome.enabled = true;
        welcome.description = "New";
        welcome.channels[0] = { ...welcome.channels[0], title: "Say hello", emoji: "👋" };
        expect(welcomeContent(previous, welcome)).toEqual({
            "enabled": true,
            "description": "New",
            "org.example.banner": "mxc://example.org/banner",
            "channels": [{ "room_id": HELLO, "title": "Say hello", "emoji": "👋", "org.example.colour": "teal" }],
        });
    });

    it("leaves out a description and an emoji that are not there any more", () => {
        const previous = {
            enabled: true,
            description: "Old",
            channels: [{ room_id: HELLO, title: "Hi", emoji: "👋" }],
        };
        const welcome = parseWelcome(previous);
        welcome.description = "  ";
        welcome.channels[0] = { ...welcome.channels[0], emoji: undefined };
        expect(welcomeContent(previous, welcome)).toEqual({
            enabled: true,
            channels: [{ room_id: HELLO, title: "Hi" }],
        });
    });

    it("writes no more than 5 channels, and not the entries the reader dropped", () => {
        const previous = { enabled: true, channels: [channel("!bad", ""), channel(HELLO)] };
        expect(welcomeContent(previous, parseWelcome(previous)).channels).toEqual([channel(HELLO)]);
    });

    it("starts from nothing where there was no content", () => {
        expect(welcomeContent(undefined, { enabled: true, description: "Hi", channels: [] })).toEqual({
            enabled: true,
            description: "Hi",
            channels: [],
        });
    });

    it("writes an entry's own fields over those it was read with", () => {
        const read = parseWelcome({ channels: [{ room_id: HELLO, title: " Hi ", emoji: "much too long" }] })
            .channels[0];
        expect(welcomeChannelEntry(read)).toEqual({ room_id: HELLO, title: "Hi" });
    });
});

describe("the children of a space", () => {
    let client: WelcomeTestClient;

    beforeEach(() => {
        client = new WelcomeTestClient();
        client.addRoom(SPACE, { space: true });
    });

    const space = () => client.getRoom(SPACE)!;

    it("are the rooms with an m.space.child whose via is not empty", () => {
        client.addChild(SPACE, RULES, ["example.org", "example.com"]);
        client.addChild(SPACE, HELLO, []);
        client.setState(SPACE, "m.space.child", {}, BUILDS);
        client.setState(SPACE, "m.space.child", { via: "example.org" }, "!text:example.org");
        client.setState(SPACE, "m.space.child", { via: [42, ""] }, "!odd:example.org");
        expect(childVia(space(), RULES)).toEqual(["example.org", "example.com"]);
        expect(childVia(space(), HELLO)).toBeNull();
        expect(childVia(space(), BUILDS)).toBeNull();
        expect(childVia(space(), "!text:example.org")).toBeNull();
        expect(childVia(space(), "!odd:example.org")).toBeNull();
        expect(childVia(space(), "!absent:example.org")).toBeNull();
        expect(childRoomIds(space())).toEqual([RULES]);
    });

    it("are the only channels shown, in the order of the event", () => {
        client.setState(SPACE, "io.lattice.welcome", EXAMPLE);
        client.addChild(SPACE, BUILDS);
        client.addChild(SPACE, RULES);
        expect(welcomeToShow(space())?.channels.map((c) => c.roomId)).toEqual([RULES, BUILDS]);
    });

    it("leave a room's channel out once it is taken out of the space", () => {
        client.setState(SPACE, "io.lattice.welcome", EXAMPLE);
        client.addChild(SPACE, HELLO);
        expect(welcomeToShow(space())?.channels.map((c) => c.roomId)).toEqual([HELLO]);
        client.addChild(SPACE, HELLO, []);
        expect(welcomeToShow(space())?.channels).toEqual([]);
    });
});

describe("welcomeToShow", () => {
    let client: WelcomeTestClient;

    beforeEach(() => {
        client = new WelcomeTestClient();
        client.addRoom(SPACE, { space: true });
        client.addChild(SPACE, HELLO);
    });

    const space = () => client.getRoom(SPACE)!;

    it("is nothing for a space without the event, or with one that is off", () => {
        expect(welcomeToShow(space())).toBeNull();
        client.setState(SPACE, "io.lattice.welcome", { ...EXAMPLE, enabled: false });
        expect(welcomeToShow(space())).toBeNull();
    });

    it("is nothing where there is no description and no channel in the space", () => {
        client.setState(SPACE, "io.lattice.welcome", { enabled: true, channels: [channel(RULES)] });
        expect(welcomeToShow(space())).toBeNull();
    });

    it("is a description alone, or channels alone", () => {
        client.setState(SPACE, "io.lattice.welcome", { enabled: true, description: "Hi" });
        expect(welcomeToShow(space())).toEqual({ description: "Hi", channels: [] });
        client.setState(SPACE, "io.lattice.welcome", { enabled: true, channels: [channel(HELLO, "Hello")] });
        expect(welcomeToShow(space())?.channels.map((c) => c.title)).toEqual(["Hello"]);
    });

    it("shows values that are not saved, and one that is off for the editor's preview", () => {
        const draft = parseWelcome({ enabled: false, description: "Draft" });
        expect(welcomeToShow(space(), draft)).toBeNull();
        expect(welcomeToShow(space(), draft, true)).toEqual({ description: "Draft", channels: [] });
        expect(readWelcome(space()).enabled).toBe(false);
    });
});
