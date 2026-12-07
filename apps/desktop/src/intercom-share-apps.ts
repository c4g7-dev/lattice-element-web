/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * One app's sound for a screen share on Windows ("Chosen sources").
 *
 * Chromium captures what one process and its children play when it is asked for the audio device
 * `applicationLoopback:<pid>` (WASAPI process loopback, Windows 10 2004 and later). Electron passes
 * the display-media handler's `audio` string to Chromium as that device id. What is missing is which
 * process an app is: this finds it as Chromium's own `GetAppMainProcessId` does for a window
 * (chrome/browser/media/webrtc/desktop_capture_devices_util_win.cc), and lists the apps that have
 * windows for the share dialog.
 *
 * The web app never hands a process id over. It names an app by its program file (`spotify.exe`),
 * or asks for the app of the window being shared (`*`), and the process is looked up here, from the
 * system's own list, each time a capture is armed.
 */

import path from "node:path";

/** The device id prefix Chromium knows for one process tree's sound (media/audio/audio_device_description.cc). */
export const APPLICATION_LOOPBACK_PREFIX = "applicationLoopback:";

/** What the web app sends for "the app of the window that is shared". */
export const SHARED_WINDOW_APP = "*";

/** The first Windows build with process loopback capture (Windows 10 2004). */
export const PROCESS_LOOPBACK_MIN_BUILD = 19041;

/** A process as the system's process list gives it. */
export interface ProcessEntry {
    pid: number;
    parentPid: number;
    /** The program file's name, without its directory. */
    exe: string;
}

/**
 * What is asked of Windows, in one place so that the logic can be tested without it (see
 * intercom-win32.ts for the real one).
 */
export interface Win32Lookup {
    /** GetWindowThreadProcessId: the process that made a window, undefined for no window. */
    windowProcessId(hwnd: number): number | undefined;
    /** The process of a window's `Windows.UI.Core.CoreWindow` child, for an app of the Store. */
    coreWindowProcessId(hwnd: number): number | undefined;
    /** Every process (CreateToolhelp32Snapshot). */
    processes(): ProcessEntry[];
    /** The program file of a process, undefined where it cannot be opened. */
    imagePath(pid: number): string | undefined;
    /** When a process started (100 ns since 1601), undefined where it cannot be opened. */
    creationTime(pid: number): bigint | undefined;
}

/** An app the share dialog lists. */
export interface ShareApp {
    /** Its program file, in lower case: what the web app names it by. */
    key: string;
    /** Its name, from the program file. */
    name: string;
    /** The titles of its windows. */
    windows: string[];
    /** Its icon, a small PNG data URL, where Electron has one. */
    icon?: string;
}

export interface ShareAppList {
    /** False where single apps cannot be shared (not Windows, too old, no lookup). */
    supported: boolean;
    apps: ShareApp[];
}

/** A window as Electron's desktopCapturer lists it. */
export interface CapturerWindow {
    id: string;
    name: string;
    /** A PNG data URL of the window's app icon. */
    icon?: string;
}

/** The build number of a Windows release as `os.release()` gives it ("10.0.19045"). */
export function windowsBuild(release: string): number | undefined {
    const match = /^\d+\.\d+\.(\d+)/.exec(release);
    return match ? Number(match[1]) : undefined;
}

/** Whether this Windows can capture one process tree's sound. */
export function hasProcessLoopback(release: string): boolean {
    return (windowsBuild(release) ?? 0) >= PROCESS_LOOPBACK_MIN_BUILD;
}

/** Whether a number can be a process id Windows hands out (never 0, the idle process, or 4, the system). */
export function isProcessId(pid: unknown): pid is number {
    return typeof pid === "number" && Number.isSafeInteger(pid) && pid > 4 && pid <= 0xffffffff;
}

/**
 * The display-media audio device of one process tree. Chromium's audio service stops on a
 * malformed one (a CHECK on the number), so nothing but a process id goes in.
 */
export function applicationLoopbackDeviceId(pid: number): string {
    if (!isProcessId(pid)) throw new Error("Invalid process id");
    return APPLICATION_LOOPBACK_PREFIX + String(pid);
}

/** The window handle in a desktopCapturer window source id (`window:<HWND>:0`). */
export function windowHandleOf(sourceId: string): number | undefined {
    const match = /^window:(\d{1,20}):\d+$/.exec(sourceId);
    if (!match) return undefined;
    const hwnd = Number(match[1]);
    return Number.isSafeInteger(hwnd) && hwnd > 0 ? hwnd : undefined;
}

/**
 * Whether a string can be what an app is named by: a program file's name ending in .exe, with
 * nothing a file name cannot have. A path is not one.
 */
export function isValidAppKey(key: unknown): key is string {
    // oxlint-disable-next-line no-control-regex
    return typeof key === "string" && /^[^\\/:*?"<>|\u0000-\u001f]{1,120}\.exe$/i.test(key) && key.trim() === key;
}

/** The key of a program file: its name, in lower case. */
export function appKeyOf(imagePath: string): string | undefined {
    const key = path.win32.basename(imagePath).toLowerCase();
    return isValidAppKey(key) ? key : undefined;
}

/** What an app is called in the list: its program file without .exe, with a capital where it has none. */
export function appNameOf(imagePath: string): string {
    const base = path.win32.basename(imagePath).replace(/\.exe$/i, "");
    return base === base.toLowerCase() ? base.charAt(0).toUpperCase() + base.slice(1) : base;
}

function samePath(a: string, b: string): boolean {
    return a.toLowerCase() === b.toLowerCase();
}

/** Whether a program file is the host of the Store's apps, whose windows belong to another process. */
export function isUwpFrameHost(imagePath: string, systemDir: string): boolean {
    return (
        samePath(path.win32.dirname(imagePath), systemDir.replace(/[\\/]+$/, "")) &&
        samePath(path.win32.basename(imagePath), "ApplicationFrameHost.exe")
    );
}

/** The parent of each process, from the process list. */
export function parentsOf(processes: ProcessEntry[]): Map<number, number> {
    return new Map(processes.map((p) => [p.pid, p.parentPid]));
}

/** How far up a process tree is followed at most. */
const MAX_ANCESTORS = 64;

/**
 * The oldest ancestor of a process that runs the same program file: the app's main process, which
 * a capture of its tree hears all of. Stops at a parent that cannot be opened, runs another
 * program, or started after its child (its id was given to another process since).
 */
export function appRootProcessId(pid: number, lookup: Win32Lookup, parents: Map<number, number>): number {
    const image = lookup.imagePath(pid);
    if (image === undefined) return pid;
    let candidate = pid;
    for (let step = 0; step < MAX_ANCESTORS; step++) {
        const parent = parents.get(candidate);
        if (!isProcessId(parent) || parent === candidate) break;
        const parentImage = lookup.imagePath(parent);
        if (parentImage === undefined || !samePath(parentImage, image)) break;
        const parentStart = lookup.creationTime(parent);
        const childStart = lookup.creationTime(candidate);
        if (parentStart !== undefined && childStart !== undefined && parentStart > childStart) break;
        candidate = parent;
    }
    return candidate;
}

/**
 * The main process of the app a window belongs to, as Chromium finds it: for an app of the Store,
 * the process of its CoreWindow (its frame belongs to ApplicationFrameHost.exe); for any other, the
 * oldest ancestor running the same program file as the window's process.
 */
export function appMainProcessId(
    hwnd: number,
    lookup: Win32Lookup,
    systemDir: string,
    parents: () => Map<number, number> = () => parentsOf(lookup.processes()),
): number | undefined {
    const pid = lookup.windowProcessId(hwnd);
    if (!isProcessId(pid)) return undefined;
    const image = lookup.imagePath(pid);
    if (image === undefined) return undefined;
    if (isUwpFrameHost(image, systemDir)) {
        const core = lookup.coreWindowProcessId(hwnd);
        return isProcessId(core) ? core : undefined;
    }
    return appRootProcessId(pid, lookup, parents());
}

/**
 * The apps that have windows, each once, with the titles of their windows: what the share dialog
 * offers. This app itself is left out, as the call would hear itself.
 */
export function listShareApps(
    windows: CapturerWindow[],
    lookup: Win32Lookup,
    { ownPid, systemDir }: { ownPid: number; systemDir: string },
): ShareApp[] {
    const parents = parentsOf(lookup.processes());
    const byKey = new Map<string, ShareApp>();
    for (const window of windows) {
        const hwnd = windowHandleOf(window.id);
        if (hwnd === undefined) continue;
        const root = appMainProcessId(hwnd, lookup, systemDir, () => parents);
        if (root === undefined || root === ownPid) continue;
        const image = lookup.imagePath(root);
        const key = image === undefined ? undefined : appKeyOf(image);
        if (image === undefined || key === undefined) continue;
        const app = byKey.get(key) ?? { key, name: appNameOf(image), windows: [] };
        const title = window.name.trim().slice(0, 200);
        if (title && !app.windows.includes(title) && app.windows.length < 8) app.windows.push(title);
        if (app.icon === undefined && window.icon?.startsWith("data:image/png;base64,")) app.icon = window.icon;
        byKey.set(key, app);
    }
    return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/**
 * The main process of the running app a key names, looked up in the system's process list: the
 * oldest of its roots where it runs more than once. Never this app itself.
 */
export function resolveAppKey(key: string, lookup: Win32Lookup, ownPid: number): number | undefined {
    if (!isValidAppKey(key)) return undefined;
    const processes = lookup.processes();
    const parents = parentsOf(processes);
    const roots = new Set<number>();
    for (const process of processes) {
        if (!isProcessId(process.pid) || process.exe.toLowerCase() !== key.toLowerCase()) continue;
        const image = lookup.imagePath(process.pid);
        // The program file's own name decides, not the list's (which may be shortened)
        if (image === undefined || appKeyOf(image) !== key.toLowerCase()) continue;
        roots.add(appRootProcessId(process.pid, lookup, parents));
    }
    roots.delete(ownPid);
    let oldest: { pid: number; start: bigint } | undefined;
    for (const pid of roots) {
        const start = lookup.creationTime(pid) ?? BigInt(Number.MAX_SAFE_INTEGER);
        if (oldest === undefined || start < oldest.start) oldest = { pid, start };
    }
    return oldest?.pid;
}

/** Why an app's sound could not be armed, for the web app to say. */
export type AppAudioRefusal = "unsupported" | "no-share" | "no-window" | "not-running";

/**
 * The process whose sound an app key stands for with the share that is on: the app of the shared
 * window for {@link SHARED_WINDOW_APP}, else the running app of that program file.
 */
export function appAudioProcess(
    key: unknown,
    sharedSourceId: string | undefined,
    lookup: Win32Lookup,
    { ownPid, systemDir }: { ownPid: number; systemDir: string },
): { pid: number } | { refused: AppAudioRefusal } {
    if (sharedSourceId === undefined) return { refused: "no-share" };
    if (key === SHARED_WINDOW_APP) {
        const hwnd = windowHandleOf(sharedSourceId);
        if (hwnd === undefined) return { refused: "no-window" };
        const pid = appMainProcessId(hwnd, lookup, systemDir);
        // A window of this app's own is shared: its sound is the call's
        if (!isProcessId(pid) || pid === ownPid) return { refused: "not-running" };
        return { pid };
    }
    if (!isValidAppKey(key)) throw new Error("Invalid app");
    const pid = resolveAppKey(key, lookup, ownPid);
    return isProcessId(pid) ? { pid } : { refused: "not-running" };
}
