/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, describe, expect, it, vi } from "vitest";

import { canStayOnTop, initPopouts, PopoutWindows } from "./intercom-popout.js";

vi.mock("electron", () => ({
    ipcMain: { handle: vi.fn() },
    screen: { getAllDisplays: vi.fn().mockReturnValue([]) },
    desktopCapturer: { getSources: vi.fn().mockResolvedValue([]) },
    app: { commandLine: { appendSwitch: vi.fn(), getSwitchValue: vi.fn().mockReturnValue("") } },
}));
vi.mock("./intercom-diagnostics.js", () => ({ logDiagnostics: vi.fn() }));

const mainFrame = { url: "vector://vector/webapp/", processId: 1, routingId: 1 } as unknown as Electron.WebFrameMain;
const callFrame = {
    url: "vector://vector/webapp/widgets/element-call/index.html",
    top: mainFrame,
} as unknown as Electron.WebFrameMain;
const otherFrame = { url: "https://player.example.org/embed", top: mainFrame } as unknown as Electron.WebFrameMain;

function fakeWindow(): {
    setAlwaysOnTop: ReturnType<typeof vi.fn>;
    isAlwaysOnTop: () => boolean;
    isDestroyed: () => boolean;
    once: (event: string, listener: () => void) => void;
    close: () => void;
} {
    let onTop = false;
    let closed: (() => void) | undefined;
    let destroyed = false;
    return {
        setAlwaysOnTop: vi.fn((on: boolean) => {
            onTop = on;
        }),
        isAlwaysOnTop: () => onTop,
        isDestroyed: () => destroyed,
        once: (event, listener) => {
            if (event === "closed") closed = listener;
        },
        close: () => {
            destroyed = true;
            closed?.();
        },
    };
}

describe("the call's pop-out windows", () => {
    it("keeps the call's own pop-out above the others, on its word", () => {
        const popouts = new PopoutWindows();
        const win = fakeWindow();
        expect(popouts.add(win as never, "intercom-popout-ada_screen_share", callFrame, mainFrame)).toBe(true);
        expect(popouts.setOnTop("intercom-popout-ada_screen_share", true)).toBe(true);
        expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(true, "floating");
        expect(popouts.setOnTop("intercom-popout-ada_screen_share", false)).toBe(false);
        expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(false, "floating");
    });

    it("answers about no window that another frame opened, nor one named otherwise", () => {
        const popouts = new PopoutWindows();
        const player = fakeWindow();
        expect(popouts.add(player as never, "intercom-popout-ben", otherFrame, mainFrame)).toBe(false);
        expect(popouts.setOnTop("intercom-popout-ben", true)).toBe(false);
        expect(player.setAlwaysOnTop).not.toHaveBeenCalled();
        const named = fakeWindow();
        expect(popouts.add(named as never, "settings", callFrame, mainFrame)).toBe(false);
        expect(popouts.add(fakeWindow() as never, "intercom-popout-ben", null, mainFrame)).toBe(false);
        // Nor anything but a name and a yes or no
        expect(popouts.setOnTop({ name: "intercom-popout-ben" }, true)).toBe(false);
        expect(popouts.setOnTop("intercom-popout-ben", "yes")).toBe(false);
    });

    it("forgets a window once it is closed", () => {
        const popouts = new PopoutWindows();
        const win = fakeWindow();
        popouts.add(win as never, "intercom-popout-ada", callFrame, mainFrame);
        win.close();
        expect(popouts.setOnTop("intercom-popout-ada", true)).toBe(false);
        expect(win.setAlwaysOnTop).not.toHaveBeenCalled();
    });

    it("can keep a window on top but on Wayland, unless the app runs on X11 there", () => {
        expect(canStayOnTop("win32", undefined, "")).toBe(true);
        expect(canStayOnTop("darwin", undefined, "")).toBe(true);
        expect(canStayOnTop("linux", "x11", "")).toBe(true);
        expect(canStayOnTop("linux", "wayland", "")).toBe(false);
        expect(canStayOnTop("linux", "wayland", "wayland")).toBe(false);
        expect(canStayOnTop("linux", "wayland", "x11")).toBe(true);
    });
});

describe("the pop-out channel", () => {
    afterEach(() => {
        global.mainWindow = null;
    });

    it("answers the main window's page only, about the call's own pop-outs", async () => {
        const { ipcMain } = await import("electron");
        vi.mocked(ipcMain.handle).mockClear();
        // Wherever the tests run, a system that can keep a window on top
        vi.stubEnv("XDG_SESSION_TYPE", "x11");
        const popouts = new PopoutWindows();
        initPopouts(popouts);
        vi.unstubAllEnvs();
        const handler = vi.mocked(ipcMain.handle).mock.calls.at(-1)![1];
        global.mainWindow = { webContents: { mainFrame } } as unknown as Electron.BrowserWindow;
        const win = fakeWindow();
        popouts.add(win as never, "intercom-popout-ada", callFrame, mainFrame);

        const page = { senderFrame: mainFrame };
        const call = { senderFrame: callFrame };
        await expect(handler(call as never, "onTop", "intercom-popout-ada", true)).rejects.toThrow("Not allowed");
        expect(win.setAlwaysOnTop).not.toHaveBeenCalled();
        await expect(handler(page as never, "caps")).resolves.toEqual({ onTop: true });
        await expect(handler(page as never, "onTop", "intercom-popout-ada", true)).resolves.toEqual({ onTop: true });
        expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(true, "floating");
        // A window that is not the call's own, by the name of one
        await expect(handler(page as never, "onTop", "intercom-popout-ben", true)).resolves.toEqual({
            onTop: false,
        });
        await expect(handler(page as never, "nonsense")).rejects.toThrow("Unknown pop-out command");
    });
});
