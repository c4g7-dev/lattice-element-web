/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { beforeEach, describe, expect, it } from "vitest";

import { hasSeenWelcome, markWelcomeSeen, parseWelcomeSeen, withSpacesSeen } from "./WelcomeSeen";
import { WelcomeTestClient } from "../../test/test-utils/welcome";

const A = "!a:example.org";
const B = "!b:example.org";

describe("io.lattice.welcome_seen", () => {
    it("reads the spaces and when they were seen", () => {
        expect(parseWelcomeSeen({ spaces: { [A]: 1764950000000, [B]: 1764950000001 } })).toEqual(
            new Map([
                [A, 1764950000000],
                [B, 1764950000001],
            ]),
        );
    });

    it("reads a missing or invalid content as {}", () => {
        for (const content of [undefined, null, "seen", [], { spaces: [A] }, { spaces: "x" }, { other: 1 }]) {
            expect(parseWelcomeSeen(content).size).toBe(0);
        }
    });

    it("passes over a space whose time is not a number", () => {
        expect([...parseWelcomeSeen({ spaces: { [A]: "yesterday", [B]: 5, "!c:x": null } }).keys()]).toEqual([B]);
    });

    it("adds its keys and keeps every other key, at the top and in spaces", () => {
        const previous = { "spaces": { [A]: 1, "!odd:x": "kept" }, "org.example.other": { x: 1 } };
        expect(withSpacesSeen(previous, [B], 7)).toEqual({
            "spaces": { [A]: 1, "!odd:x": "kept", [B]: 7 },
            "org.example.other": { x: 1 },
        });
        expect(previous.spaces).toEqual({ [A]: 1, "!odd:x": "kept" });
    });

    it("keeps the first time a space was seen", () => {
        expect(withSpacesSeen({ spaces: { [A]: 1 } }, [A], 9)).toEqual({ spaces: { [A]: 1 } });
    });

    it("starts from {} over an invalid content", () => {
        expect(withSpacesSeen("nonsense", [A], 3)).toEqual({ spaces: { [A]: 3 } });
        expect(withSpacesSeen({ spaces: [B], keep: true }, [A], 3)).toEqual({ spaces: { [A]: 3 }, keep: true });
    });

    describe("in the account data", () => {
        let client: WelcomeTestClient;

        beforeEach(() => {
            client = new WelcomeTestClient();
        });

        it("is written with the keys already there, and read back", async () => {
            client.putAccountData("io.lattice.welcome_seen", { spaces: { [A]: 1 }, other: "kept" });
            expect(hasSeenWelcome(client.asClient, B)).toBe(false);
            await markWelcomeSeen(client.asClient, [B], 5);
            expect(client.setAccountData).toHaveBeenCalledWith("io.lattice.welcome_seen", {
                spaces: { [A]: 1, [B]: 5 },
                other: "kept",
            });
            expect(hasSeenWelcome(client.asClient, A)).toBe(true);
            expect(hasSeenWelcome(client.asClient, B)).toBe(true);
        });

        it("is not written where every space is in it already", async () => {
            client.putAccountData("io.lattice.welcome_seen", { spaces: { [A]: 1 } });
            await markWelcomeSeen(client.asClient, [A]);
            await markWelcomeSeen(client.asClient, []);
            expect(client.setAccountData).not.toHaveBeenCalled();
        });
    });
});
