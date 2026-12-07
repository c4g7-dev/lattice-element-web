/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
    appAudioProcess,
    appKeyOf,
    applicationLoopbackDeviceId,
    appMainProcessId,
    appNameOf,
    appRootProcessId,
    hasProcessLoopback,
    isUwpFrameHost,
    isValidAppKey,
    listShareApps,
    parentsOf,
    resolveAppKey,
    SHARED_WINDOW_APP,
    type Win32Lookup,
    windowHandleOf,
    windowsBuild,
} from "./intercom-share-apps.js";

const SYSTEM = "C:\\Windows\\System32";
const OWN = 900;

interface FakeProcess {
    pid: number;
    parent: number;
    image?: string;
    /** When it started; later processes have larger numbers. */
    start?: number;
}

/**
 * A made-up machine: Explorer, a browser with its helpers, a game started by its launcher, a music
 * player run twice, an app of the Store in its frame host, and this app.
 */
const machine: FakeProcess[] = [
    { pid: 8, parent: 4, image: "C:\\Windows\\System32\\smss.exe", start: 1 },
    { pid: 100, parent: 8, image: "C:\\Windows\\explorer.exe", start: 10 },
    { pid: 200, parent: 100, image: "C:\\Program Files\\Browser\\browser.exe", start: 20 },
    { pid: 201, parent: 200, image: "C:\\Program Files\\Browser\\browser.exe", start: 21 },
    { pid: 202, parent: 201, image: "C:\\Program Files\\Browser\\browser.exe", start: 22 },
    { pid: 300, parent: 100, image: "D:\\Games\\Launcher\\launcher.exe", start: 30 },
    { pid: 310, parent: 300, image: "D:\\Games\\Star Courier\\StarCourier.exe", start: 31 },
    { pid: 311, parent: 310, image: "D:\\Games\\Star Courier\\StarCourier.exe", start: 32 },
    { pid: 400, parent: 100, image: "C:\\Apps\\Tunebox\\tunebox.exe", start: 45 },
    { pid: 401, parent: 100, image: "C:\\Apps\\Tunebox\\tunebox.exe", start: 40 },
    { pid: 500, parent: 600, image: "C:\\Windows\\System32\\ApplicationFrameHost.exe", start: 50 },
    { pid: 510, parent: 600, image: "C:\\Program Files\\WindowsApps\\Notes\\Notes.exe", start: 51 },
    { pid: 900, parent: 100, image: "C:\\Users\\x\\AppData\\Local\\Programs\\intercom\\InterCom.exe", start: 90 },
    { pid: 901, parent: 900, image: "C:\\Users\\x\\AppData\\Local\\Programs\\intercom\\InterCom.exe", start: 91 },
    // An elevated process that cannot be opened
    { pid: 700, parent: 100, start: 70 },
];

/** Windows by handle: the process that made each, and a Store app's CoreWindow. */
const windows: Record<number, { pid: number; core?: number }> = {
    1001: { pid: 202 }, // a browser window made by a helper process
    1002: { pid: 311 }, // the game
    1003: { pid: 400 }, // the player
    1004: { pid: 500, core: 510 }, // the Store app in its frame
    1005: { pid: 500 }, // a frame without its CoreWindow (yet)
    1006: { pid: 901 }, // a window of this app
    1007: { pid: 700 }, // an elevated window
};

function fakeLookup(processes: FakeProcess[] = machine): Win32Lookup {
    const byPid = new Map(processes.map((p) => [p.pid, p]));
    return {
        windowProcessId: (hwnd) => windows[hwnd]?.pid,
        coreWindowProcessId: (hwnd) => windows[hwnd]?.core,
        processes: () =>
            processes.map((p) => ({
                pid: p.pid,
                parentPid: p.parent,
                exe: p.image?.split("\\").pop() ?? "",
            })),
        imagePath: (pid) => byPid.get(pid)?.image,
        creationTime: (pid) => {
            const process = byPid.get(pid);
            return process?.image !== undefined && process.start !== undefined ? BigInt(process.start) : undefined;
        },
    };
}

describe("Windows' version", () => {
    it("is read off os.release(), and process loopback needs 10 2004 (build 19041)", () => {
        expect(windowsBuild("10.0.19045")).toBe(19045);
        expect(windowsBuild("nonsense")).toBeUndefined();
        expect(hasProcessLoopback("10.0.18363")).toBe(false);
        expect(hasProcessLoopback("10.0.19041")).toBe(true);
        expect(hasProcessLoopback("10.0.26100")).toBe(true);
        expect(hasProcessLoopback("6.1.7601")).toBe(false);
        expect(hasProcessLoopback("")).toBe(false);
    });
});

describe("the grant", () => {
    it("names one process tree as Chromium's audio device", () => {
        expect(applicationLoopbackDeviceId(4321)).toBe("applicationLoopback:4321");
        expect(applicationLoopbackDeviceId(0xffffffff)).toBe("applicationLoopback:4294967295");
    });

    it("takes nothing but a process id, as a malformed one stops Chromium's audio service", () => {
        for (const pid of [0, 4, -1, 1.5, 2 ** 32, Number.NaN, Number.POSITIVE_INFINITY, "4321", null]) {
            expect(() => applicationLoopbackDeviceId(pid as number)).toThrow("Invalid process id");
        }
    });
});

describe("a window source", () => {
    it("gives its window handle", () => {
        expect(windowHandleOf("window:1001:0")).toBe(1001);
        expect(windowHandleOf("window:65552:1")).toBe(65552);
    });

    it("is nothing for a screen or anything malformed", () => {
        for (const id of [
            "screen:0:0",
            "window:0:0",
            "window:abc:0",
            "window:1001",
            "window:1001:0;x",
            "",
            "window:-1:0",
        ]) {
            expect(windowHandleOf(id)).toBeUndefined();
        }
        expect(windowHandleOf("window:99999999999999999999:0")).toBeUndefined();
    });
});

describe("an app's key", () => {
    it("is a program file's name", () => {
        expect(isValidAppKey("tunebox.exe")).toBe(true);
        expect(isValidAppKey("Star Courier (x64).EXE")).toBe(true);
        expect(appKeyOf("D:\\Games\\Star Courier\\StarCourier.exe")).toBe("starcourier.exe");
    });

    it("is never a path, a pattern, another kind of file or something else", () => {
        for (const key of [
            "C:\\Apps\\tunebox.exe",
            "../tunebox.exe",
            "a/b.exe",
            "*.exe",
            SHARED_WINDOW_APP,
            "tunebox.dll",
            "tunebox",
            " tunebox.exe",
            "tune\nbox.exe",
            `${"a".repeat(121)}.exe`,
            "",
            42,
            null,
            { key: "tunebox.exe" },
        ]) {
            expect(isValidAppKey(key)).toBe(false);
        }
    });

    it("is shown as the program's name", () => {
        expect(appNameOf("C:\\Apps\\Tunebox\\tunebox.exe")).toBe("Tunebox");
        expect(appNameOf("D:\\Games\\Star Courier\\StarCourier.exe")).toBe("StarCourier");
    });
});

describe("an app's main process", () => {
    const lookup = fakeLookup();
    const parents = parentsOf(lookup.processes());

    it("is the oldest ancestor running the same program, as Chromium finds it", () => {
        expect(appRootProcessId(202, lookup, parents)).toBe(200);
        expect(appRootProcessId(200, lookup, parents)).toBe(200);
        // A launcher is another program: the game is its own app
        expect(appRootProcessId(311, lookup, parents)).toBe(310);
    });

    it("stops at a parent that started after its child: its id went to another process", () => {
        const reused = fakeLookup([
            { pid: 50, parent: 60, image: "C:\\Apps\\tool.exe", start: 5 },
            { pid: 60, parent: 1, image: "C:\\Apps\\tool.exe", start: 9 },
        ]);
        expect(appRootProcessId(50, reused, parentsOf(reused.processes()))).toBe(50);
    });

    it("stops at a parent it cannot open, and survives a loop in the list", () => {
        const closed = fakeLookup([
            { pid: 50, parent: 60, image: "C:\\Apps\\tool.exe", start: 5 },
            { pid: 60, parent: 1 },
        ]);
        expect(appRootProcessId(50, closed, parentsOf(closed.processes()))).toBe(50);
        const loop = fakeLookup([
            { pid: 50, parent: 60, image: "C:\\Apps\\tool.exe", start: 5 },
            { pid: 60, parent: 50, image: "C:\\Apps\\tool.exe", start: 5 },
        ]);
        expect([50, 60]).toContain(appRootProcessId(50, loop, parentsOf(loop.processes())));
    });

    it("is the CoreWindow's process for an app of the Store", () => {
        expect(isUwpFrameHost("C:\\Windows\\System32\\ApplicationFrameHost.exe", SYSTEM)).toBe(true);
        expect(isUwpFrameHost("c:\\windows\\system32\\applicationframehost.exe", "C:\\Windows\\System32\\")).toBe(true);
        expect(isUwpFrameHost("C:\\Temp\\ApplicationFrameHost.exe", SYSTEM)).toBe(false);
        expect(appMainProcessId(1004, lookup, SYSTEM)).toBe(510);
        expect(appMainProcessId(1005, lookup, SYSTEM)).toBeUndefined();
    });

    it("is found from a window, and is nothing for a window that is gone or cannot be opened", () => {
        expect(appMainProcessId(1001, lookup, SYSTEM)).toBe(200);
        expect(appMainProcessId(1002, lookup, SYSTEM)).toBe(310);
        expect(appMainProcessId(4242, lookup, SYSTEM)).toBeUndefined();
        expect(appMainProcessId(1007, lookup, SYSTEM)).toBeUndefined();
    });
});

describe("the apps the share dialog offers", () => {
    const lookup = fakeLookup();
    const capturer = [
        { id: "window:1003:0", name: "Song - Tunebox", icon: "data:image/png;base64,AAAA" },
        { id: "window:1001:0", name: "News - Browser", icon: "https://example.org/icon.png" },
        { id: "window:1002:0", name: "Star Courier" },
        { id: "window:1004:0", name: "Notes" },
        { id: "window:1006:0", name: "Lattice" },
        { id: "window:1007:0", name: "Administrator: Console" },
        { id: "window:1003:0", name: "Song - Tunebox" },
        { id: "screen:0:0", name: "Entire screen" },
    ];

    it("are the apps with windows, each once, by name, without this app", () => {
        const apps = listShareApps(capturer, lookup, { ownPid: OWN, systemDir: SYSTEM });
        expect(apps).toEqual([
            { key: "browser.exe", name: "Browser", windows: ["News - Browser"] },
            { key: "notes.exe", name: "Notes", windows: ["Notes"] },
            { key: "starcourier.exe", name: "StarCourier", windows: ["Star Courier"] },
            {
                key: "tunebox.exe",
                name: "Tunebox",
                windows: ["Song - Tunebox"],
                // Only an image made here, never an address
                icon: "data:image/png;base64,AAAA",
            },
        ]);
    });
});

describe("an app named by the web app", () => {
    const lookup = fakeLookup();

    it("is the running app's main process, the oldest where it runs twice", () => {
        expect(resolveAppKey("browser.exe", lookup, OWN)).toBe(200);
        expect(resolveAppKey("starcourier.exe", lookup, OWN)).toBe(310);
        expect(resolveAppKey("TUNEBOX.EXE", lookup, OWN)).toBe(401);
    });

    it("is never this app, nor an app that is not running", () => {
        expect(resolveAppKey("intercom.exe", lookup, OWN)).toBeUndefined();
        expect(resolveAppKey("missing.exe", lookup, OWN)).toBeUndefined();
        expect(resolveAppKey("C:\\Apps\\Tunebox\\tunebox.exe", lookup, OWN)).toBeUndefined();
    });

    it("goes by the program file, not by the process list's name for it", () => {
        const renamed = fakeLookup([{ pid: 50, parent: 1, image: "C:\\Apps\\other.exe", start: 1 }]);
        const list = renamed.processes;
        renamed.processes = () => list().map((p) => ({ ...p, exe: "tunebox.exe" }));
        expect(resolveAppKey("tunebox.exe", renamed, OWN)).toBeUndefined();
    });

    it("is the shared window's app for '*', looked up from the window here", () => {
        const options = { ownPid: OWN, systemDir: SYSTEM };
        expect(appAudioProcess("*", "window:1001:0", lookup, options)).toEqual({ pid: 200 });
        expect(appAudioProcess("*", "window:1004:0", lookup, options)).toEqual({ pid: 510 });
        expect(appAudioProcess("*", "screen:0:0", lookup, options)).toEqual({ refused: "no-window" });
        // A window of this app: its sound is the call's
        expect(appAudioProcess("*", "window:1006:0", lookup, options)).toEqual({ refused: "not-running" });
        expect(appAudioProcess("*", undefined, lookup, options)).toEqual({ refused: "no-share" });
    });

    it("is refused without a share, and never taken as anything but a key", () => {
        const options = { ownPid: OWN, systemDir: SYSTEM };
        expect(appAudioProcess("tunebox.exe", undefined, lookup, options)).toEqual({ refused: "no-share" });
        expect(appAudioProcess("tunebox.exe", "screen:0:0", lookup, options)).toEqual({ pid: 401 });
        expect(appAudioProcess("missing.exe", "screen:0:0", lookup, options)).toEqual({ refused: "not-running" });
        // A process id is not a key
        expect(() => appAudioProcess(401, "screen:0:0", lookup, options)).toThrow("Invalid app");
        expect(() => appAudioProcess("401", "screen:0:0", lookup, options)).toThrow("Invalid app");
        expect(() => appAudioProcess("C:\\Apps\\Tunebox\\tunebox.exe", "screen:0:0", lookup, options)).toThrow(
            "Invalid app",
        );
    });
});
