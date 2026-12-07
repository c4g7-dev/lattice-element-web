/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";
import { type Display } from "electron";

import {
    ARM_WINDOW_MS,
    hostDisplay,
    HyprlandWatch,
    hyprlandCorrection,
    isCallFrame,
    isFrameOf,
    macosVersion,
    noteCapturerSources,
    parseHyprlandEvent,
    parseHyprlandVersion,
    ShareCapture,
    shareCaptureCapabilities,
    type HostDisplay,
} from "./intercom-share-capture.js";

vi.mock("electron", () => ({
    ipcMain: { handle: vi.fn() },
    screen: { getAllDisplays: vi.fn().mockReturnValue([]) },
}));
vi.mock("./intercom-diagnostics.js", () => ({ logDiagnostics: vi.fn() }));

describe("what the share capture can do", () => {
    it("adds the system's sound to a share that is on, on Windows", () => {
        expect(shareCaptureCapabilities("win32", "10.0.26100")).toEqual({
            platform: "windows",
            systemAudio: "live",
            appAudio: false,
        });
    });

    it("never gives the system's sound on Linux, where outputs are shared one by one", () => {
        expect(shareCaptureCapabilities("linux", "6.12.0")).toEqual({
            platform: "linux",
            systemAudio: "none",
            appAudio: true,
        });
    });

    it("follows the macOS version: no tap before 14.2, the system's picker from 15", () => {
        expect(shareCaptureCapabilities("darwin", "23.1.0").systemAudio).toBe("none");
        expect(shareCaptureCapabilities("darwin", "23.2.0").systemAudio).toBe("live");
        expect(shareCaptureCapabilities("darwin", "24.1.0").systemAudio).toBe("start");
        expect(shareCaptureCapabilities("darwin", "24.1.0", false).systemAudio).toBe("live");
        expect(shareCaptureCapabilities("darwin", "25.0.0").systemAudio).toBe("start");
    });

    it("reads the macOS version off the Darwin release", () => {
        expect(macosVersion("19.6.0")).toEqual([10, 15]);
        expect(macosVersion("23.2.0")).toEqual([14, 2]);
        expect(macosVersion("24.6.0")).toEqual([15, 6]);
        expect(macosVersion("25.1.0")).toEqual([26, 1]);
        expect(macosVersion("nonsense")).toBeUndefined();
    });
});

describe("the share that is on", () => {
    const screen: Electron.Streams["video"] = { id: "screen:1:0", name: "Screen 2" };
    const live = shareCaptureCapabilities("win32", "10.0");

    it("is granted again with the system's sound once, without the picker, when armed", () => {
        let now = 1000;
        const capture = new ShareCapture({ capabilities: live, now: () => now });
        expect(capture.arm()).toBe(false); // nothing granted yet
        capture.granted(screen);
        expect(capture.arm()).toBe(true);
        expect(capture.takeArmed(true)).toEqual({ id: "screen:1:0", name: "Screen 2" });
        // Once only
        expect(capture.takeArmed(true)).toBeUndefined();

        capture.arm();
        now += ARM_WINDOW_MS + 1;
        expect(capture.takeArmed(true)).toBeUndefined();
    });

    it("is not granted to a request without audio, nor where the system cannot add it live", () => {
        const capture = new ShareCapture({ capabilities: live });
        capture.granted(screen);
        capture.arm();
        expect(capture.takeArmed(false)).toBeUndefined();
        // Disarmed by that request
        expect(capture.takeArmed(true)).toBeUndefined();

        const linux = new ShareCapture({ capabilities: shareCaptureCapabilities("linux", "6.0") });
        linux.granted(screen);
        expect(linux.arm()).toBe(false);
    });

    it("forgets a cancelled pick", () => {
        const capture = new ShareCapture({ capabilities: live });
        capture.granted(screen);
        capture.granted({ id: "", name: "" });
        expect(capture.arm()).toBe(false);
    });

    it("names the display a screen shows, as the picker listed it", async () => {
        const side: HostDisplay = { id: "7", label: "Side", rotation: 90, width: 1200, height: 1920 };
        const capture = new ShareCapture({ capabilities: live, displays: () => [side] });
        noteCapturerSources([{ id: "screen:1:0", display_id: "7" }]);
        capture.granted(screen);
        await expect(capture.source()).resolves.toEqual({
            kind: "screen",
            name: "Screen 2",
            display: side,
            displays: [side],
        });
        capture.granted({ id: "window:42:0", name: "Notes" });
        await expect(capture.source()).resolves.toMatchObject({ kind: "window", name: "Notes" });
    });

    it("says what Hyprland says on Wayland, where the portal names nothing", async () => {
        const hyprland = {
            monitor: vi.fn().mockResolvedValue({ name: "DP-2", correction: 90 }),
            sharesWindow: false,
        } as unknown as HyprlandWatch;
        const capture = new ShareCapture({ capabilities: live, wayland: true, hyprland });
        await expect(capture.source()).resolves.toEqual({
            kind: "screen",
            name: "",
            displays: [],
            monitor: { name: "DP-2", correction: 90 },
        });
    });
});

describe("Electron's displays", () => {
    it("are sized in device pixels as they are turned", () => {
        expect(
            hostDisplay({
                id: 7,
                label: "Side",
                rotation: 90,
                scaleFactor: 1.5,
                size: { width: 800, height: 1280 },
            } as Display),
        ).toEqual({ id: "7", label: "Side", rotation: 90, width: 1200, height: 1920 });
    });
});

describe("Hyprland", () => {
    it("tells its screencasts in either form", () => {
        expect(parseHyprlandEvent("screencast>>1,0")).toEqual({ active: true, kind: "monitor" });
        expect(parseHyprlandEvent("screencast>>1,1")).toEqual({ active: true, kind: "window" });
        expect(parseHyprlandEvent("screencastv2>>1,monitor,DP-2")).toEqual({
            active: true,
            kind: "monitor",
            name: "DP-2",
        });
        expect(parseHyprlandEvent("screencast>>0,0")).toEqual({ active: false, kind: "monitor" });
        expect(parseHyprlandEvent("workspace>>2")).toBeUndefined();
    });

    it("keeps the monitor's name across both events of one screencast", () => {
        const watch = new HyprlandWatch(undefined);
        watch.read("screencastv2>>1,monitor,DP-2\nscreen");
        watch.read("cast>>1,0\n");
        expect((watch as unknown as { current: unknown }).current).toEqual({
            active: true,
            kind: "monitor",
            name: "DP-2",
        });
        watch.read("screencast>>0,0\n");
        expect((watch as unknown as { current: unknown }).current).toEqual({ active: false });
    });

    it("turns back a monitor's transform before 0.57, and nothing from then on", () => {
        expect(hyprlandCorrection(1, [0, 56])).toBe(90);
        expect(hyprlandCorrection(3, [0, 56])).toBe(270);
        expect(hyprlandCorrection(2, [0, 45])).toBe(180);
        expect(hyprlandCorrection(0, [0, 56])).toBe(0);
        // Flipped: left alone
        expect(hyprlandCorrection(5, [0, 56])).toBeUndefined();
        expect(hyprlandCorrection(1, [0, 57])).toBe(0);
        expect(hyprlandCorrection(1, [1, 0])).toBe(0);
    });

    it("reads its version", () => {
        expect(parseHyprlandVersion({ tag: "v0.56.1-12-gabc" })).toEqual([0, 56]);
        expect(parseHyprlandVersion({ version: "0.57.0" })).toEqual([0, 57]);
        expect(parseHyprlandVersion(null)).toBeUndefined();
    });
});

it("tells a frame of the main window from one of another", () => {
    const main = { processId: 3, routingId: 1 };
    expect(isFrameOf({ top: { processId: 3, routingId: 1 } as Electron.WebFrameMain }, main)).toBe(true);
    expect(isFrameOf({ top: { processId: 4, routingId: 1 } as Electron.WebFrameMain }, main)).toBe(false);
    expect(isFrameOf(null, main)).toBe(false);
    expect(isFrameOf({ top: null }, main)).toBe(false);
});

it("gives the armed grant's frame check only to the bundled call in the main window", () => {
    const top = { processId: 3, routingId: 1 } as Electron.WebFrameMain;
    const main = { processId: 3, routingId: 1, url: "vector://vector/webapp/#/room/!a:example.org" };
    const frame = (url: string, frameTop: Electron.WebFrameMain | null = top) => ({ top: frameTop, url });
    // The call this app bundles
    expect(isCallFrame(frame("vector://vector/webapp/widgets/element-call/room?roomId=!a"), main)).toBe(true);
    // Other frames of the same window: a room's widget, an embedded player, the page itself
    expect(isCallFrame(frame("https://widgets.example.org/widgets/element-call/"), main)).toBe(false);
    expect(isCallFrame(frame("https://www.youtube-nocookie.com/embed/abcdefghijk"), main)).toBe(false);
    expect(isCallFrame(frame("vector://vector/webapp/#/room/!a:example.org"), main)).toBe(false);
    // Another scheme or host with the same path; a vector:// URL's origin is "null", so it must not decide
    expect(isCallFrame(frame("evil://vector/webapp/widgets/element-call/"), main)).toBe(false);
    expect(isCallFrame(frame("vector://other/webapp/widgets/element-call/"), main)).toBe(false);
    // The call's address, but in another window
    const otherTop = { processId: 9, routingId: 1 } as Electron.WebFrameMain;
    expect(isCallFrame(frame("vector://vector/webapp/widgets/element-call/", otherTop), main)).toBe(false);
    expect(isCallFrame(null, main)).toBe(false);
    expect(isCallFrame(frame("not a url"), main)).toBe(false);
});
