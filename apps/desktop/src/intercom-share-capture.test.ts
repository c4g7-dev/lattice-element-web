/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";
import { type Display } from "electron";

import {
    type AppAudioOptions,
    armedGrantFor,
    ARM_WINDOW_MS,
    canRecapture,
    forgetSharesWithCall,
    grantArmedDisplayMedia,
    hostDisplay,
    HyprlandWatch,
    hyprlandCorrection,
    isCallFrame,
    isFrameOf,
    macosVersion,
    noteCapturerSources,
    parseHyprlandEvent,
    parseHyprlandVersion,
    initShareCapture,
    ShareCapture,
    shareCaptureCapabilities,
    shareNumber,
    type HostDisplay,
    type HyprlandScreencast,
} from "./intercom-share-capture.js";
import { type Win32Lookup } from "./intercom-share-apps.js";

vi.mock("electron", () => ({
    ipcMain: { handle: vi.fn() },
    screen: { getAllDisplays: vi.fn().mockReturnValue([]) },
    desktopCapturer: { getSources: vi.fn().mockResolvedValue([]) },
    app: { commandLine: { appendSwitch: vi.fn(), getSwitchValue: vi.fn() } },
}));
vi.mock("./intercom-diagnostics.js", () => ({ logDiagnostics: vi.fn() }));

/** A share the picker granted and the call says is on (the first where not given). */
function shareOn(capture: ShareCapture, video: Electron.Streams["video"], share = 1): void {
    capture.granted(video, share);
    capture.started(share);
}

describe("what the share capture can do", () => {
    it("adds the system's sound to a share that is on, on Windows", () => {
        expect(shareCaptureCapabilities("win32", "10.0.26100")).toEqual({
            platform: "windows",
            systemAudio: "live",
            appAudio: false,
        });
    });

    it("offers single apps on Windows 10 2004 and later, where the process lookup loaded", () => {
        expect(shareCaptureCapabilities("win32", "10.0.19041", true, true).appAudio).toBe(true);
        expect(shareCaptureCapabilities("win32", "10.0.22631", true, false).appAudio).toBe(false);
        // Too old: said so, for the dialog to say it
        expect(shareCaptureCapabilities("win32", "10.0.18363", true, true)).toEqual({
            platform: "windows",
            systemAudio: "live",
            appAudio: false,
            appAudioReason: "os-version",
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
        shareOn(capture, screen);
        expect(capture.arm()).toBe(true);
        expect(capture.takeArmed(true)).toEqual({ video: { id: "screen:1:0", name: "Screen 2" }, audio: "system" });
        // Once only
        expect(capture.takeArmed(true)).toBeUndefined();

        capture.arm();
        now += ARM_WINDOW_MS + 1;
        expect(capture.takeArmed(true)).toBeUndefined();
    });

    it("is not granted to a request without audio, nor where the system cannot add it live", () => {
        const capture = new ShareCapture({ capabilities: live });
        shareOn(capture, screen);
        capture.arm();
        expect(capture.takeArmed(false)).toBeUndefined();
        // Disarmed by that request
        expect(capture.takeArmed(true)).toBeUndefined();

        const linux = new ShareCapture({ capabilities: shareCaptureCapabilities("linux", "6.0") });
        shareOn(linux, screen);
        expect(linux.arm()).toBe(false);
    });

    it("is granted again without the picker for its picture alone, where the picker is this app's", () => {
        let now = 1000;
        const capture = new ShareCapture({ capabilities: live, now: () => now, recapture: true });
        expect(capture.armRecapture()).toBe(false); // nothing granted yet
        shareOn(capture, screen);
        expect(capture.armRecapture()).toBe(true);
        // Only to a request without audio: the share's sound is a capture of its own
        expect(capture.takeArmed(false)).toEqual({ video: { id: "screen:1:0", name: "Screen 2" }, audio: "none" });
        expect(capture.takeArmed(false)).toBeUndefined();
        capture.armRecapture();
        expect(capture.takeArmed(true)).toBeUndefined();
        expect(capture.takeArmed(false)).toBeUndefined();
        // And an arm with sound is not one without
        capture.arm();
        expect(capture.takeArmed(false)).toBeUndefined();
        capture.armRecapture();
        now += ARM_WINDOW_MS + 1;
        expect(capture.takeArmed(false)).toBeUndefined();
        // Each share its own source
        shareOn(capture, { id: "window:42:0", name: "Notes" }, 2);
        expect(capture.armRecapture(3)).toBe(false);
        expect(capture.armRecapture(2)).toBe(true);
        expect(capture.takeArmed(false)?.video).toEqual({ id: "window:42:0", name: "Notes" });

        const grant = vi.fn();
        grantArmedDisplayMedia(grant, { video: { id: "screen:1:0", name: "Screen 2" }, audio: "none" }, "win32");
        expect(grant).toHaveBeenCalledWith({ video: { id: "screen:1:0", name: "Screen 2" } });
    });

    it("is not granted again for its picture where the picker is the system's", () => {
        const wayland = new ShareCapture({ capabilities: live, wayland: true, recapture: true });
        shareOn(wayland, screen);
        expect(wayland.armRecapture()).toBe(false);
        const unsaid = new ShareCapture({ capabilities: live });
        shareOn(unsaid, screen);
        expect(unsaid.armRecapture()).toBe(false);

        expect(canRecapture("win32", "10.0.26100")).toBe(true);
        expect(canRecapture("linux", "6.0", true, false)).toBe(true);
        expect(canRecapture("linux", "6.0", true, true)).toBe(false);
        // macOS 15 and later with the system's picker, which bypasses the request handler
        expect(canRecapture("darwin", "24.1.0")).toBe(false);
        expect(canRecapture("darwin", "24.1.0", false)).toBe(true);
        expect(canRecapture("darwin", "23.4.0")).toBe(true);
        expect(canRecapture("freebsd", "14.0")).toBe(false);
    });

    it("forgets a cancelled pick", () => {
        const capture = new ShareCapture({ capabilities: live });
        shareOn(capture, screen);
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

describe("a share's grant, which lives no longer than the share", () => {
    const live = shareCaptureCapabilities("win32", "10.0");
    const screen: Electron.Streams["video"] = { id: "screen:1:0", name: "Screen 2" };
    const notes: Electron.Streams["video"] = { id: "window:42:0", name: "Notes" };

    it("is armed only while the call says the share is on, and forgotten once it says it is off", async () => {
        const capture = new ShareCapture({ capabilities: live, recapture: true });
        capture.granted(screen);
        // Picked, but not said to be on (it may have failed to start)
        expect(capture.arm()).toBe(false);
        expect(capture.armRecapture()).toBe(false);
        capture.started(1);
        expect(capture.arm()).toBe(true);

        // Stopped by the user, by the system, or failed: what was armed goes, and the grant
        capture.ended(1);
        expect(capture.takeArmed(true)).toBeUndefined();
        expect(capture.arm()).toBe(false);
        expect(capture.armRecapture()).toBe(false);
        await expect(capture.source()).resolves.toBeUndefined();
        // Said to be on again, it has no source until one is picked
        capture.started(1);
        expect(capture.arm()).toBe(false);
        expect(capture.armRecapture()).toBe(false);
        capture.granted(notes);
        expect(capture.armRecapture()).toBe(true);
        expect(capture.takeArmed(false)?.video).toEqual(notes);
    });

    it("re-arms a share that runs, as often as asked, while another share ends", () => {
        const capture = new ShareCapture({ capabilities: live, recapture: true });
        shareOn(capture, screen);
        shareOn(capture, notes, 2);
        for (let i = 0; i < 3; i++) {
            expect(capture.armRecapture()).toBe(true);
            expect(capture.takeArmed(false)?.video).toEqual(screen);
        }
        expect(capture.arm()).toBe(true);
        // Share 2 ends: share 1's arm stays, share 2 cannot be armed
        capture.ended(2);
        expect(capture.takeArmed(true)).toEqual({ video: screen, audio: "system" });
        expect(capture.arm(2)).toBe(false);
        // What was armed for share 2 goes with it, and what was said for its next picker
        shareOn(capture, notes, 2);
        capture.arm(2);
        capture.begin(2);
        capture.ended(2);
        expect(capture.takeArmed(true)).toBeUndefined();
        expect(capture.takeShare(true)).toBe(1);
    });

    it("is never taken nor used up by a request from another frame than the call's", () => {
        const top = { processId: 3, routingId: 1 } as Electron.WebFrameMain;
        const main = { processId: 3, routingId: 1, url: "vector://vector/webapp/" };
        const call = { top, url: "vector://vector/webapp/widgets/element-call/index.html" };
        const widget = { top, url: "https://widgets.example.org/widgets/element-call/" };
        const capture = new ShareCapture({ capabilities: live, recapture: true });
        shareOn(capture, screen);
        capture.armRecapture();
        expect(armedGrantFor(capture, { frame: widget, audioRequested: false }, main)).toBeUndefined();
        expect(armedGrantFor(capture, { frame: null, audioRequested: false }, main)).toBeUndefined();
        expect(armedGrantFor(capture, { frame: call, audioRequested: false }, main)).toEqual({
            video: screen,
            audio: "none",
        });
        expect(armedGrantFor(capture, { frame: call, audioRequested: false }, main)).toBeUndefined();
    });

    it("is forgotten with every other when the call's frame or the window's page loads anew, or goes", () => {
        const listeners = new Map<string, (...args: unknown[]) => void>();
        const mainFrame = { processId: 3, routingId: 1, url: "vector://vector/webapp/#/room/!a:example.org" };
        const contents = {
            mainFrame,
            on: (event: string, listener: (...args: unknown[]) => void) => listeners.set(event, listener),
        } as unknown as Electron.WebContents;
        const capture = new ShareCapture({ capabilities: live, recapture: true });
        forgetSharesWithCall(contents, capture);

        const top = mainFrame as unknown as Electron.WebFrameMain;
        const callUrl = "vector://vector/webapp/widgets/element-call/index.html?widgetId=1";
        const callFrame = { top, url: callUrl };
        const navigate = (frame: object | null, url: string, isMainFrame = false, isSameDocument = false): void =>
            listeners.get("did-start-navigation")!({ frame, url, isMainFrame, isSameDocument });
        const shared = (): boolean => {
            const armed = capture.armRecapture(1) || capture.armRecapture(2);
            capture.takeArmed(false);
            return armed;
        };
        const share = (): void => {
            shareOn(capture, screen);
            shareOn(capture, notes, 2);
            capture.arm(2);
        };

        share();
        // Within the call's page, and other frames of the window: the shares go on
        navigate(callFrame, `${callUrl}#/room/!a`, false, true);
        navigate({ top, url: "https://widgets.example.org/w" }, "https://widgets.example.org/x");
        expect(capture.takeArmed(true)?.video).toEqual(notes);
        expect(shared()).toBe(true);

        // The call's frame reloads: nothing of it is left, armed or granted
        capture.arm(2);
        navigate(callFrame, callUrl);
        expect(capture.takeArmed(true)).toBeUndefined();
        expect(shared()).toBe(false);
        expect(capture.arm(2)).toBe(false);

        // The call's frame goes elsewhere, or a new one loads the call
        share();
        navigate(callFrame, "https://elsewhere.example.org/");
        expect(shared()).toBe(false);
        share();
        navigate({ top, url: "" }, callUrl);
        expect(shared()).toBe(false);

        // The window's page loads anew, its process is gone, or it is closed
        for (const go of [
            () => navigate(null, "vector://vector/webapp/", true),
            () => listeners.get("render-process-gone")!({}, { reason: "crashed" }),
            () => listeners.get("destroyed")!(),
        ]) {
            share();
            expect(shared()).toBe(true);
            share();
            go();
            expect(shared()).toBe(false);
        }
    });

    it("is said on and off over the channel, and every one forgotten when the call's widget stops", async () => {
        const { ipcMain } = await import("electron");
        vi.mocked(ipcMain.handle).mockClear();
        vi.stubEnv("XDG_SESSION_TYPE", "x11");
        const capture = initShareCapture();
        const handler = vi.mocked(ipcMain.handle).mock.calls.at(-1)![1];
        const mainFrame = { url: "vector://vector/webapp/" };
        global.mainWindow = { webContents: { mainFrame } } as unknown as Electron.BrowserWindow;
        const started = vi.spyOn(capture, "started");
        try {
            const page = { senderFrame: mainFrame };
            const other = { senderFrame: { url: "vector://vector/webapp/widgets/element-call/" } };
            await expect(handler(other as never, "reset")).rejects.toThrow("Not allowed");
            await expect(handler(other as never, "started", 2)).rejects.toThrow("Not allowed");

            capture.granted(screen);
            capture.granted(notes, 2);
            await expect(handler(page as never, "started", 2)).resolves.toEqual({});
            await expect(handler(page as never, "started")).resolves.toEqual({});
            expect(started.mock.calls).toEqual([[2], [1]]);
            await expect(handler(page as never, "ended", 2)).resolves.toEqual({});
            await expect(capture.source(2)).resolves.toBeUndefined();
            await expect(capture.source(1)).resolves.toMatchObject({ name: "Screen 2" });

            // The call's widget stopped (closed, or hung up): every grant goes
            await expect(handler(page as never, "reset")).resolves.toEqual({});
            await expect(capture.source(1)).resolves.toBeUndefined();
        } finally {
            global.mainWindow = null;
            vi.unstubAllEnvs();
        }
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

describe("one app's sound (Windows)", () => {
    const window: Electron.Streams["video"] = { id: "window:1001:0", name: "News - Browser" };
    const screen: Electron.Streams["video"] = { id: "screen:0:0", name: "Entire screen" };
    // A browser (200) whose window was made by a helper (201), a player, and this app (900)
    const images: Record<number, string> = {
        200: "C:\\Apps\\browser.exe",
        201: "C:\\Apps\\browser.exe",
        400: "C:\\Apps\\tunebox.exe",
        900: "C:\\Apps\\InterCom.exe",
    };
    const lookup: Win32Lookup = {
        windowProcessId: (hwnd) => ({ 1001: 201, 1006: 900 })[hwnd],
        coreWindowProcessId: () => undefined,
        processes: () => [
            { pid: 200, parentPid: 100, exe: "browser.exe" },
            { pid: 201, parentPid: 200, exe: "browser.exe" },
            { pid: 400, parentPid: 100, exe: "tunebox.exe" },
            { pid: 900, parentPid: 100, exe: "InterCom.exe" },
        ],
        imagePath: (pid) => images[pid],
        creationTime: (pid) => BigInt(pid),
    };
    /** With the lookup, or with none (null: it failed to load). */
    const apps = (found: Win32Lookup | null = lookup): AppAudioOptions => ({
        lookup: async () => found ?? undefined,
        windows: async () => [
            { id: "window:1001:0", name: "News - Browser" },
            { id: "window:1006:0", name: "Lattice" },
        ],
        ownPid: 900,
        systemDir: "C:\\Windows\\System32",
    });
    const windows = shareCaptureCapabilities("win32", "10.0.22631");

    it("is offered once the process lookup is loaded, and not where it failed to load", async () => {
        await expect(new ShareCapture({ capabilities: windows, apps: apps() }).capabilities()).resolves.toMatchObject({
            appAudio: true,
        });
        const failed = new ShareCapture({ capabilities: windows, apps: apps(null) });
        await expect(failed.capabilities()).resolves.toMatchObject({ appAudio: false });
        await expect(failed.listApps()).resolves.toEqual({ supported: false, apps: [] });
        await expect(failed.armApp("tunebox.exe")).resolves.toEqual({ armed: false, reason: "unsupported" });
        // Nor on a Windows too old for it, whatever the lookup
        const old = new ShareCapture({ capabilities: shareCaptureCapabilities("win32", "10.0.18363"), apps: apps() });
        await expect(old.capabilities()).resolves.toMatchObject({ appAudio: false, appAudioReason: "os-version" });
        await expect(old.armApp("tunebox.exe")).resolves.toEqual({ armed: false, reason: "unsupported" });
    });

    it("lists the apps with windows, without this app", async () => {
        const capture = new ShareCapture({ capabilities: windows, apps: apps() });
        await expect(capture.listApps()).resolves.toEqual({
            supported: true,
            apps: [{ key: "browser.exe", name: "Browser", windows: ["News - Browser"] }],
        });
    });

    it("is granted once, with the shared source, for the process looked up here", async () => {
        let now = 1000;
        const capture = new ShareCapture({ capabilities: windows, apps: apps(), now: () => now });
        // Nothing is shared yet
        await expect(capture.armApp("tunebox.exe")).resolves.toEqual({ armed: false, reason: "no-share" });
        shareOn(capture, window);
        await expect(capture.armApp("tunebox.exe")).resolves.toEqual({ armed: true });
        expect(capture.takeArmed(true)).toEqual({ video: window, audio: { pid: 400 } });
        expect(capture.takeArmed(true)).toBeUndefined();

        // The shared window's app: the browser's main process, not the helper that made the window
        await capture.armApp("*");
        expect(capture.takeArmed(true)).toEqual({ video: window, audio: { pid: 200 } });

        await capture.armApp("tunebox.exe");
        now += ARM_WINDOW_MS + 1;
        expect(capture.takeArmed(true)).toBeUndefined();

        // The share stopped: no app's sound goes with a source that is no longer shared
        capture.ended(1);
        await expect(capture.armApp("tunebox.exe")).resolves.toEqual({ armed: false, reason: "no-share" });
        await expect(capture.armApp("*")).resolves.toEqual({ armed: false, reason: "no-share" });
    });

    it("is refused for a screen's window app, an app not running, and this app", async () => {
        const capture = new ShareCapture({ capabilities: windows, apps: apps() });
        shareOn(capture, screen);
        await expect(capture.armApp("*")).resolves.toEqual({ armed: false, reason: "no-window" });
        await expect(capture.armApp("missing.exe")).resolves.toEqual({ armed: false, reason: "not-running" });
        await expect(capture.armApp("intercom.exe")).resolves.toEqual({ armed: false, reason: "not-running" });
        capture.granted({ id: "window:1006:0", name: "Lattice" });
        await expect(capture.armApp("*")).resolves.toEqual({ armed: false, reason: "not-running" });
        expect(capture.takeArmed(true)).toBeUndefined();
    });

    it("never takes a process id or a path from the web app", async () => {
        const capture = new ShareCapture({ capabilities: windows, apps: apps() });
        shareOn(capture, window);
        for (const app of [400, "400", "C:\\Apps\\tunebox.exe", { pid: 400 }, undefined]) {
            await expect(capture.armApp(app)).rejects.toThrow("Invalid app");
        }
        expect(capture.takeArmed(true)).toBeUndefined();
    });

    it("is disarmed by a request without audio, and replaces an armed system sound", async () => {
        const capture = new ShareCapture({ capabilities: windows, apps: apps() });
        shareOn(capture, window);
        await capture.armApp("tunebox.exe");
        expect(capture.takeArmed(false)).toBeUndefined();
        expect(capture.takeArmed(true)).toBeUndefined();
        capture.arm();
        await capture.armApp("tunebox.exe");
        expect(capture.takeArmed(true)?.audio).toEqual({ pid: 400 });
    });

    it("answers the armed request with Chromium's device for the process tree", () => {
        const callback = vi.fn();
        grantArmedDisplayMedia(callback, { video: window, audio: { pid: 400 } }, "win32");
        expect(callback).toHaveBeenCalledWith({ video: window, audio: "applicationLoopback:400" });

        callback.mockClear();
        grantArmedDisplayMedia(callback, { video: window, audio: "system" }, "win32");
        expect(callback).toHaveBeenCalledWith({ video: window, audio: "loopbackWithoutChrome" });

        callback.mockClear();
        expect(() => grantArmedDisplayMedia(callback, { video: window, audio: { pid: 0 } }, "win32")).toThrow();
        expect(callback).not.toHaveBeenCalled();
    });
});

describe("several shares of the call", () => {
    const live = shareCaptureCapabilities("win32", "10.0");
    const left: Electron.Streams["video"] = { id: "screen:1:0", name: "Left" };
    const notes: Electron.Streams["video"] = { id: "window:42:0", name: "Notes" };

    it("reads a share's number, 1 to 3", () => {
        expect([1, 2, 3].map(shareNumber)).toEqual([1, 2, 3]);
        for (const bad of [0, 4, 1.5, "2", null, undefined]) expect(shareNumber(bad)).toBeUndefined();
    });

    it("keeps each share's grant apart, a picker not said to be another's being the first's", () => {
        const capture = new ShareCapture({ capabilities: live });
        expect(capture.takeShare(true)).toBe(1);
        shareOn(capture, left, 1);
        capture.begin(2);
        // Only the call's own frame says which share a picker is for
        expect(capture.takeShare(false)).toBe(1);
        capture.begin(2);
        expect(capture.takeShare(true)).toBe(2);
        shareOn(capture, notes, 2);
        // Said for one picker only
        expect(capture.takeShare(true)).toBe(1);

        expect(capture.arm(2)).toBe(true);
        expect(capture.takeArmed(true)).toEqual({ video: { id: "window:42:0", name: "Notes" }, audio: "system" });
        expect(capture.arm()).toBe(true);
        expect(capture.takeArmed(true)).toEqual({ video: { id: "screen:1:0", name: "Left" }, audio: "system" });
        // A share never granted cannot be armed
        expect(capture.arm(3)).toBe(false);
    });

    it("forgets the share a picker was said to be for once it is late", () => {
        let now = 0;
        const capture = new ShareCapture({ capabilities: live, now: () => now });
        capture.begin(3);
        now += ARM_WINDOW_MS + 1;
        // The capture failed before its picker: the next one is the first's again
        expect(capture.takeShare(true)).toBe(1);
    });

    it("tells what each share shows", async () => {
        const capture = new ShareCapture({ capabilities: live });
        capture.granted(left);
        capture.granted(notes, 2);
        await expect(capture.source()).resolves.toMatchObject({ kind: "screen", name: "Left" });
        await expect(capture.source(2)).resolves.toMatchObject({ kind: "window", name: "Notes" });
        await expect(capture.source(3)).resolves.toBeUndefined();
    });

    it("takes the screencast that starts after a share's grant on Hyprland as that share's", async () => {
        let tell: ((event: HyprlandScreencast, named: boolean) => void) | undefined;
        const monitor = vi.fn(async (cast?: HyprlandScreencast) =>
            cast?.name ? { name: cast.name, correction: cast.name === "DP-2" ? 90 : 0 } : undefined,
        );
        const hyprland = {
            onScreencast: (listener: typeof tell) => (tell = listener),
            monitor,
            sharesWindow: false,
        } as unknown as HyprlandWatch;
        const capture = new ShareCapture({ capabilities: live, wayland: true, hyprland });
        capture.granted({ id: "screen:1:0", name: "" }, 1);
        tell!({ active: true, kind: "monitor" }, false);
        tell!({ active: true, kind: "monitor", name: "DP-1" }, true);
        capture.granted({ id: "screen:1:0", name: "" }, 2);
        tell!({ active: true, kind: "monitor", name: "DP-2" }, true);

        await expect(capture.source(1)).resolves.toMatchObject({ monitor: { name: "DP-1", correction: 0 } });
        await expect(capture.source(2)).resolves.toMatchObject({ monitor: { name: "DP-2", correction: 90 } });
        // Share 1 ends: its screencast with it, share 2's stays
        tell!({ active: false, kind: "monitor", name: "DP-1" }, true);
        await expect(capture.source(1)).resolves.toEqual({ kind: "unknown", name: "", displays: [] });
        await expect(capture.source(2)).resolves.toMatchObject({ monitor: { name: "DP-2" } });
    });

    it("answers over the channel by share, and says it keeps them apart", async () => {
        const { ipcMain } = await import("electron");
        vi.mocked(ipcMain.handle).mockClear();
        // Not the Wayland session the tests may run in: what the picker granted is known
        vi.stubEnv("XDG_SESSION_TYPE", "x11");
        const capture = initShareCapture();
        const handler = vi.mocked(ipcMain.handle).mock.calls.at(-1)![1];
        const mainFrame = { url: "vector://vector/webapp/" };
        global.mainWindow = { webContents: { mainFrame } } as unknown as Electron.BrowserWindow;
        try {
            const page = { senderFrame: mainFrame };
            await expect(handler(page as never, "caps")).resolves.toMatchObject({ shares: true });
            await expect(handler(page as never, "begin", 2)).resolves.toEqual({});
            expect(capture.takeShare(true)).toBe(2);
            await expect(handler(page as never, "begin", 7)).rejects.toThrow("No share given");
            capture.granted(notes, 2);
            await expect(handler(page as never, "source", 2)).resolves.toMatchObject({ name: "Notes" });
            // Nonsense for a share is the first share, as a request without one
            await expect(handler(page as never, "source", "x")).resolves.toBeNull();
        } finally {
            global.mainWindow = null;
            vi.unstubAllEnvs();
        }
    });
});

describe("the share capture channel", () => {
    it("answers the main window's page only", async () => {
        const { ipcMain } = await import("electron");
        vi.mocked(ipcMain.handle).mockClear();
        initShareCapture();
        const handler = vi.mocked(ipcMain.handle).mock.calls.at(-1)![1];
        const mainFrame = { url: "vector://vector/webapp/" };
        global.mainWindow = { webContents: { mainFrame } } as unknown as Electron.BrowserWindow;
        try {
            // The call's frame, or any other, goes through the web app
            const other = { senderFrame: { url: "vector://vector/webapp/widgets/element-call/" } };
            await expect(handler(other as never, "armApp", "tunebox.exe")).rejects.toThrow("Not allowed");
            await expect(handler(other as never, "apps")).rejects.toThrow("Not allowed");
            const page = { senderFrame: mainFrame };
            // Not Windows here: nothing to list or arm
            await expect(handler(page as never, "apps")).resolves.toEqual({ supported: false, apps: [] });
            await expect(handler(page as never, "armApp", "tunebox.exe")).resolves.toEqual({
                armed: false,
                reason: "unsupported",
            });
            // Not where nothing was granted
            await expect(handler(page as never, "armRecapture", 2)).resolves.toEqual({ armed: false });
            await expect(handler(other as never, "armRecapture")).rejects.toThrow("Not allowed");
            await expect(handler(page as never, "caps")).resolves.toMatchObject({
                shares: true,
                recapture: expect.any(Boolean),
            });
            await expect(handler(page as never, "nonsense")).rejects.toThrow("Unknown share capture command");
        } finally {
            global.mainWindow = null;
        }
    });
});
