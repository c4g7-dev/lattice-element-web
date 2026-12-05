/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Room, SyncState } from "matrix-js-sdk/src/matrix";

import { firstStartKey, WelcomeOnce, type WelcomeOnceDeps } from "./WelcomeOnce";
import { ME, WelcomeTestClient } from "../../test/test-utils/welcome";

const OLD = "!old:example.org";
const NEW = "!new:example.org";
const PLAIN = "!plain:example.org";
const HELLO = "!hello:example.org";
const NOW = 1764950000000;

const WELCOME = { enabled: true, description: "Say hi.", channels: [{ room_id: HELLO, title: "Say hello" }] };

/** The deps of WelcomeOnce: an open space that can be changed, and what was shown. */
class Deps implements WelcomeOnceDeps {
    public active: string | undefined = "home";
    public busy = false;
    public readonly shown: string[] = [];
    public readonly items = new Map<string, string>();
    private readonly listeners = new Set<() => void>();

    public activeSpace = (): string | undefined => this.active;
    public onActiveSpaceChange = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };
    public isBusy = (): boolean => this.busy;
    public show = (space: Room): void => {
        this.shown.push(space.roomId);
    };
    public storage = {
        getItem: (key: string): string | null => this.items.get(key) ?? null,
        setItem: (key: string, value: string): void => void this.items.set(key, value),
    };
    public now = (): number => NOW;

    /** Opens a space, as a click in the rail would. */
    public open(spaceId: string | undefined): void {
        this.active = spaceId;
        for (const listener of this.listeners) listener();
    }

    public get listening(): number {
        return this.listeners.size;
    }
}

/** Lets the writes and the first-start marking run. */
const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
};

const seenContent = (client: WelcomeTestClient): unknown =>
    client.getAccountData("io.lattice.welcome_seen")?.getContent();

describe("WelcomeOnce", () => {
    let client: WelcomeTestClient;
    let deps: Deps;
    let once: WelcomeOnce;

    /** A space with a welcome screen to show, joined or not. */
    const addSpace = (spaceId: string, { joined = true, welcome = true } = {}): void => {
        client.addRoom(spaceId, { space: true, joined });
        client.addChild(spaceId, HELLO);
        if (welcome) client.setState(spaceId, "io.lattice.welcome", WELCOME);
    };

    beforeEach(() => {
        client = new WelcomeTestClient();
        deps = new Deps();
        addSpace(OLD);
        addSpace(PLAIN, { welcome: false });
    });

    afterEach(() => {
        once?.stop();
    });

    const start = async (): Promise<void> => {
        once = new WelcomeOnce(client.asClient, deps);
        once.start();
        await settle();
    };

    /** A device that has started before, so the spaces of before are marked already. */
    const notFirstStart = (): void => {
        deps.items.set(firstStartKey(ME), "1");
    };

    describe("on the first start", () => {
        it("marks every space already joined as seen, without showing anything", async () => {
            deps.active = OLD;
            addSpace(NEW, { joined: false });
            await start();
            expect(seenContent(client)).toEqual({ spaces: { [OLD]: NOW, [PLAIN]: NOW } });
            expect(deps.items.get(firstStartKey(ME))).toBe(String(NOW));
            expect(deps.shown).toEqual([]);
            deps.open(PLAIN);
            deps.open(OLD);
            expect(deps.shown).toEqual([]);
        });

        it("keeps the keys the account data had", async () => {
            client.putAccountData("io.lattice.welcome_seen", { "spaces": { "!other:x": 5 }, "org.example": true });
            await start();
            expect(seenContent(client)).toEqual({
                "spaces": { "!other:x": 5, [OLD]: NOW, [PLAIN]: NOW },
                "org.example": true,
            });
        });

        it("still shows the welcome screen of a space joined afterwards", async () => {
            addSpace(NEW, { joined: false });
            await start();
            client.setMyMembership(NEW, true);
            deps.open(NEW);
            expect(deps.shown).toEqual([NEW]);
        });

        it("does nothing before the first sync with the server, the cached one not counting", async () => {
            client.setSyncState(null);
            deps.active = OLD;
            await start();
            expect(once.isReady).toBe(false);
            client.setSyncState(SyncState.Prepared);
            await settle();
            expect(once.isReady).toBe(false);
            expect(client.setAccountData).not.toHaveBeenCalled();
            client.setSyncState(SyncState.Syncing);
            await settle();
            expect(once.isReady).toBe(true);
            expect(seenContent(client)).toEqual({ spaces: { [OLD]: NOW, [PLAIN]: NOW } });
            expect(deps.shown).toEqual([]);
        });

        it("tries again on the next start where the marks could not be written, showing nothing meanwhile", async () => {
            client.setAccountData.mockRejectedValueOnce(new Error("offline"));
            deps.active = OLD;
            await start();
            expect(deps.items.has(firstStartKey(ME))).toBe(false);
            deps.open(PLAIN);
            deps.open(OLD);
            expect(deps.shown).toEqual([]);
        });
    });

    describe("after the first start", () => {
        beforeEach(() => {
            notFirstStart();
            addSpace(NEW);
        });

        it("shows a space's welcome screen the first time it is opened, and notes it", async () => {
            await start();
            deps.open(NEW);
            await settle();
            expect(deps.shown).toEqual([NEW]);
            expect(seenContent(client)).toEqual({ spaces: { [NEW]: NOW } });
        });

        it("shows it once", async () => {
            await start();
            deps.open(NEW);
            deps.open(PLAIN);
            deps.open(NEW);
            await settle();
            expect(deps.shown).toEqual([NEW]);
            // Nor on the next start
            once.stop();
            deps.shown.length = 0;
            await start();
            deps.open(PLAIN);
            deps.open(NEW);
            expect(deps.shown).toEqual([]);
        });

        it("shows it for the space that is open when the app has synced", async () => {
            deps.active = NEW;
            await start();
            expect(deps.shown).toEqual([NEW]);
        });

        it("does not show what another device has seen", async () => {
            client.putAccountData("io.lattice.welcome_seen", { spaces: { [NEW]: 1 } });
            await start();
            deps.open(NEW);
            expect(deps.shown).toEqual([]);
        });

        it("adds its key and keeps every other key", async () => {
            client.putAccountData("io.lattice.welcome_seen", {
                "spaces": { "!a:x": 1, "!odd:x": "kept" },
                "org.example.flag": [1, 2],
            });
            await start();
            deps.open(NEW);
            await settle();
            expect(seenContent(client)).toEqual({
                "spaces": { "!a:x": 1, "!odd:x": "kept", [NEW]: NOW },
                "org.example.flag": [1, 2],
            });
        });

        it("reads a missing or invalid content as {}", async () => {
            client.putAccountData("io.lattice.welcome_seen", { spaces: "all of them" });
            await start();
            deps.open(NEW);
            await settle();
            expect(deps.shown).toEqual([NEW]);
            expect(seenContent(client)).toEqual({ spaces: { [NEW]: NOW } });
        });

        it("does not show it again after leaving the space and joining again", async () => {
            await start();
            deps.open(NEW);
            await settle();
            client.setMyMembership(NEW, false);
            deps.open(undefined);
            client.setMyMembership(NEW, true);
            deps.open(NEW);
            expect(deps.shown).toEqual([NEW]);
            expect(seenContent(client)).toEqual({ spaces: { [NEW]: NOW } });
        });

        it("waits for the join of a space that is open while the user is only invited", async () => {
            const INVITED = "!invited:example.org";
            addSpace(INVITED, { joined: false });
            await start();
            deps.open(INVITED);
            expect(deps.shown).toEqual([]);
            client.setMyMembership(INVITED, true);
            expect(deps.shown).toEqual([INVITED]);
        });

        it("shows nothing for a space without a welcome screen, or with one that is off or empty", async () => {
            await start();
            deps.open(PLAIN);
            client.setState(NEW, "io.lattice.welcome", { ...WELCOME, enabled: false });
            deps.open(NEW);
            client.setState(NEW, "io.lattice.welcome", {
                enabled: true,
                channels: [{ room_id: "!gone:x", title: "Gone" }],
            });
            deps.open(PLAIN);
            deps.open(NEW);
            expect(deps.shown).toEqual([]);
            expect(client.setAccountData).not.toHaveBeenCalled();
            // Once it has one, it is shown the next time
            client.setState(NEW, "io.lattice.welcome", WELCOME);
            deps.open(PLAIN);
            deps.open(NEW);
            expect(deps.shown).toEqual([NEW]);
        });

        it("waits while a call is ringing or a dialog is open, for the next time the space is opened", async () => {
            await start();
            deps.busy = true;
            deps.open(NEW);
            expect(deps.shown).toEqual([]);
            expect(client.setAccountData).not.toHaveBeenCalled();
            deps.busy = false;
            deps.open(PLAIN);
            expect(deps.shown).toEqual([]);
            deps.open(NEW);
            expect(deps.shown).toEqual([NEW]);
        });

        it("passes over what is not a space: Home, a room, a room it does not know", async () => {
            await start();
            client.addRoom("!room:example.org");
            for (const key of ["home", "!room:example.org", "!unknown:example.org", undefined]) deps.open(key);
            expect(deps.shown).toEqual([]);
        });

        it("stops listening when it is stopped", async () => {
            await start();
            expect(deps.listening).toBe(1);
            once.stop();
            expect(deps.listening).toBe(0);
            deps.open(NEW);
            expect(deps.shown).toEqual([]);
        });
    });
});

describe("firstStartKey", () => {
    it("is per account", () => {
        expect(firstStartKey("@a:x")).not.toEqual(firstStartKey("@b:x"));
    });
});

afterEach(() => {
    vi.restoreAllMocks();
});
