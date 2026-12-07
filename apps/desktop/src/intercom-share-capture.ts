/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { ipcMain, screen, type Display, type IpcMainInvokeEvent, type Streams, type WebFrameMain } from "electron";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import { logDiagnostics } from "./intercom-diagnostics.js";

/**
 * What the desktop app can do for a screen share beyond its picker, for Element Call's share
 * controls: the system's sound added to or taken from a share that is on, and what is shared (for
 * turning a screen whose frames come sideways). See Element Call's `shareCaptureHost.ts`, whose
 * shapes these are.
 */

/** The IPC channel of the preload's `intercomShareCapture` calls. */
export const SHARE_CAPTURE_CHANNEL = "intercomShareCapture";

export type SystemAudioSupport = "live" | "start" | "none";

export interface ShareCaptureCapabilities {
    platform: "linux" | "windows" | "macos" | "other";
    systemAudio: SystemAudioSupport;
    appAudio: boolean;
}

export interface HostDisplay {
    id: string;
    label: string;
    /** Clockwise, in degrees. */
    rotation: number;
    /** In device pixels, as the display is turned. */
    width: number;
    height: number;
}

export interface SharedSource {
    kind: "screen" | "window" | "unknown";
    name: string;
    display?: HostDisplay;
    displays: HostDisplay[];
    monitor?: { name: string; correction: number };
}

/**
 * The macOS version a Darwin kernel release stands for: Darwin 23 is macOS 14, and its minor
 * version follows macOS's (Darwin 23.2 is macOS 14.2). From Darwin 25 on macOS is numbered by year
 * (Darwin 25 is macOS 26).
 */
export function macosVersion(darwinRelease: string): [number, number] | undefined {
    const match = /^(\d+)\.(\d+)/.exec(darwinRelease);
    if (!match) return undefined;
    const major = Number(match[1]);
    const minor = Number(match[2]);
    if (major < 20) return [10, major - 4];
    if (major < 25) return [major - 9, minor];
    return [major + 1, minor];
}

/**
 * What the system's sound can be with a share here.
 *  - Windows: Chromium loops it back for any capture, so a share that is on can have it added
 *    by a second capture of the same source, granted here without the picker.
 *  - macOS 14.2 and later: the same, through the CoreAudio tap, where this app's own picker is
 *    used; on macOS 15 and later the system's picker is used, which bypasses the request handler,
 *    so the sound only comes with the share. Before 14.2 there is no tap.
 *  - Linux: Chromium's loopback is the default output's monitor, which has the call itself in it:
 *    never granted. Single outputs are shared instead (see intercom-share-audio.ts).
 */
export function shareCaptureCapabilities(
    platform: NodeJS.Platform = process.platform,
    release: string = os.release(),
    useSystemPicker = true,
): ShareCaptureCapabilities {
    if (platform === "win32") return { platform: "windows", systemAudio: "live", appAudio: false };
    if (platform === "linux") return { platform: "linux", systemAudio: "none", appAudio: true };
    if (platform === "darwin") {
        const [major, minor] = macosVersion(release) ?? [0, 0];
        const tap = major > 14 || (major === 14 && minor >= 2);
        const systemPicker = useSystemPicker && major >= 15;
        return {
            platform: "macos",
            systemAudio: !tap ? "none" : systemPicker ? "start" : "live",
            appAudio: false,
        };
    }
    return { platform: "other", systemAudio: "start", appAudio: false };
}

/** An Electron display as the call sees it: its size in device pixels, as it is turned. */
export function hostDisplay(display: Display): HostDisplay {
    return {
        id: String(display.id),
        label: display.label ?? "",
        rotation: display.rotation,
        width: Math.round(display.size.width * display.scaleFactor),
        height: Math.round(display.size.height * display.scaleFactor),
    };
}

/** A Hyprland screencast as its event socket tells it. */
export interface HyprlandScreencast {
    active: boolean;
    kind?: "monitor" | "window";
    /** The monitor's name, for a monitor (Hyprland 0.50 and later). */
    name?: string;
}

/**
 * Reads a line of Hyprland's event socket: `screencast>>1,0` (on; 0 for a monitor, 1 for a
 * window) and, from Hyprland 0.50, `screencastv2>>1,monitor,DP-2` as well.
 */
export function parseHyprlandEvent(line: string): HyprlandScreencast | undefined {
    const v2 = /^screencastv2>>([01]),([^,]*),(.*)$/.exec(line);
    if (v2) {
        const kind = v2[2] === "monitor" ? "monitor" : v2[2] === "window" ? "window" : undefined;
        return {
            active: v2[1] === "1",
            ...(kind && { kind }),
            ...(kind === "monitor" && v2[3] && { name: v2[3] }),
        };
    }
    const v1 = /^screencast>>([01]),([01])$/.exec(line);
    if (v1) return { active: v1[1] === "1", kind: v1[2] === "0" ? "monitor" : "window" };
    return undefined;
}

/**
 * The clockwise turn the frames of a Hyprland monitor need to be upright. Before 0.57 its
 * screencopy handed over the panel's own buffer, unturned; from 0.57 the frames come as the user
 * sees the monitor. Flipped monitors are left alone. Reasoned from Hyprland's source, not
 * measured on a turned monitor.
 */
export function hyprlandCorrection(transform: number, version: [number, number] | undefined): number | undefined {
    if (version !== undefined && (version[0] > 0 || version[1] >= 57)) return 0;
    return ({ 0: 0, 1: 90, 2: 180, 3: 270 } as Record<number, number>)[transform];
}

export function parseHyprlandVersion(json: unknown): [number, number] | undefined {
    const v = json as { tag?: unknown; version?: unknown } | null;
    for (const value of [v?.version, v?.tag]) {
        const match = typeof value === "string" ? /v?(\d+)\.(\d+)/.exec(value) : null;
        if (match) return [Number(match[1]), Number(match[2])];
    }
    return undefined;
}

/** Hyprland's sockets, where the app runs on Hyprland. */
function hyprlandSockets(env: NodeJS.ProcessEnv = process.env): { events: string; requests: string } | undefined {
    const signature = env.HYPRLAND_INSTANCE_SIGNATURE;
    if (!signature || /[/\\]/.test(signature)) return undefined;
    const dir = path.join(env.XDG_RUNTIME_DIR ?? `/run/user/${process.getuid?.() ?? 0}`, "hypr", signature);
    return { events: path.join(dir, ".socket2.sock"), requests: path.join(dir, ".socket.sock") };
}

/** Asks Hyprland's request socket, as `hyprctl -j` does, without starting a process. */
function hyprlandRequest(socket: string, command: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        const client = net.createConnection(socket, () => client.end(`j/${command}`));
        client.setTimeout(1000, () => client.destroy(new Error("Hyprland did not answer")));
        client.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        client.on("error", reject);
        client.on("close", () => {
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
            } catch (e) {
                reject(e);
            }
        });
    });
}

/** Follows Hyprland's screencasts, which say which monitor the portal shares. */
export class HyprlandWatch {
    private current: HyprlandScreencast = { active: false };
    private buffer = "";

    public constructor(private readonly sockets = hyprlandSockets()) {}

    public start(): void {
        if (!this.sockets) return;
        const client = net.createConnection(this.sockets.events);
        client.on("data", (chunk) => this.read(chunk.toString("utf8")));
        // No Hyprland after all, or it went away: the monitor stays unknown
        client.on("error", () => undefined);
        client.unref();
    }

    public read(text: string): void {
        const lines = (this.buffer + text).split("\n");
        this.buffer = lines.pop() ?? "";
        for (const line of lines) {
            const event = parseHyprlandEvent(line);
            if (!event) continue;
            // The v1 event comes beside the v2 one and knows no name: it keeps the name it has
            this.current = event.active
                ? { ...event, ...(event.name === undefined && this.current.name && { name: this.current.name }) }
                : { active: false };
        }
    }

    /** The shared monitor and how its frames need to be turned, while a monitor is shared. */
    public async monitor(): Promise<{ name: string; correction: number } | undefined> {
        const { active, kind, name } = this.current;
        if (!this.sockets || !active || kind !== "monitor" || !name) return undefined;
        const [monitors, version] = await Promise.all([
            hyprlandRequest(this.sockets.requests, "monitors"),
            hyprlandRequest(this.sockets.requests, "version").catch(() => undefined),
        ]);
        const monitor = Array.isArray(monitors)
            ? (monitors as { name?: unknown; transform?: unknown }[]).find((m) => m.name === name)
            : undefined;
        if (typeof monitor?.transform !== "number") return undefined;
        const correction = hyprlandCorrection(monitor.transform, parseHyprlandVersion(version));
        return correction === undefined ? undefined : { name, correction };
    }

    /** Whether a screencast of a window is on. */
    public get sharesWindow(): boolean {
        return this.current.active && this.current.kind === "window";
    }
}

/**
 * Whether a frame is the given main frame or one of the frames in its page: the call's iframe
 * in the main window, not a frame of another window.
 */
export function isFrameOf(
    frame: Pick<WebFrameMain, "top"> | null | undefined,
    mainFrame: Pick<WebFrameMain, "processId" | "routingId"> | undefined,
): boolean {
    const top = frame?.top;
    return !!top && !!mainFrame && top.processId === mainFrame.processId && top.routingId === mainFrame.routingId;
}

/**
 * Whether a frame is the call this app bundles (`widgets/element-call/` beside the main frame's page) inside the
 * main window. Only that frame may take the armed grant: any other frame of the window (a room's widget, an
 * embedded player) gets the picker, so it can never capture the screen without the user choosing it.
 */
export function isCallFrame(
    frame: (Pick<WebFrameMain, "top"> & { url?: string }) | null | undefined,
    mainFrame: (Pick<WebFrameMain, "processId" | "routingId"> & { url?: string }) | undefined,
): boolean {
    if (!frame?.url || !mainFrame?.url || !isFrameOf(frame, mainFrame)) return false;
    try {
        const call = new URL("./widgets/element-call/", mainFrame.url);
        const url = new URL(frame.url);
        // Protocol and host, not origin: the origin of a vector:// URL is "null" for every such URL
        return url.protocol === call.protocol && url.host === call.host && url.pathname.startsWith(call.pathname);
    } catch {
        return false;
    }
}

/** The display each capturer source shows, as the picker last listed them. */
const sourceDisplays = new Map<string, string>();

/** Remembers which display each screen source shows (`display_id`), for {@link ShareCapture.source}. */
export function noteCapturerSources(sources: { id: string; display_id?: string }[]): void {
    for (const source of sources) if (source.display_id) sourceDisplays.set(source.id, source.display_id);
}

/** How long a second capture of the shared source is granted without the picker after arming. */
export const ARM_WINDOW_MS = 10_000;

type GrantedVideo = { id: string; name: string };

/**
 * The share that is on, as far as this app granted it: its source, for a second capture of it with
 * the system's sound, and what it shows.
 */
export class ShareCapture {
    private last: GrantedVideo | undefined;
    private armedUntil = 0;

    public constructor(
        private readonly options: {
            capabilities: ShareCaptureCapabilities;
            now?: () => number;
            displays?: () => HostDisplay[];
            wayland?: boolean;
            hyprland?: HyprlandWatch;
        },
    ) {}

    private now(): number {
        return this.options.now?.() ?? Date.now();
    }

    /** Remembers what the picker granted. */
    public granted(video: Streams["video"]): void {
        this.last = video && "id" in video && video.id ? { id: video.id, name: video.name ?? "" } : undefined;
    }

    /**
     * Has the next request with audio answered with the source granted last and the system's
     * sound, without the picker, within {@link ARM_WINDOW_MS}.
     * @returns whether it will be
     */
    public arm(): boolean {
        if (this.options.capabilities.systemAudio !== "live" || this.last === undefined) return false;
        this.armedUntil = this.now() + ARM_WINDOW_MS;
        return true;
    }

    /**
     * The source to grant a request with at once, where one was armed for it. Disarms either way:
     * it answers one request only.
     */
    public takeArmed(audioRequested: boolean): GrantedVideo | undefined {
        const armed = this.armedUntil >= this.now();
        this.armedUntil = 0;
        return armed && audioRequested ? this.last : undefined;
    }

    /** What the share that is on shows, as far as this app can tell. */
    public async source(): Promise<SharedSource | undefined> {
        const displays = this.options.displays?.() ?? [];
        const monitor = await this.options.hyprland?.monitor().catch(() => undefined);
        if (this.options.wayland) {
            // The portal's picker says nothing of what it shares; Hyprland does
            const kind = monitor ? "screen" : this.options.hyprland?.sharesWindow ? "window" : "unknown";
            return { kind, name: "", displays, ...(monitor && { monitor }) };
        }
        const last = this.last;
        if (last === undefined) return undefined;
        const prefix = last.id.split(":")[0];
        const kind = prefix === "screen" ? "screen" : prefix === "window" ? "window" : "unknown";
        const displayId = sourceDisplays.get(last.id);
        const display = displayId !== undefined ? displays.find((d) => d.id === displayId) : undefined;
        return { kind, name: last.name, displays, ...(display && { display }) };
    }
}

export type ShareCaptureCommand = "caps" | "arm" | "source";

/**
 * Answers the web app's share capture calls. Only the main frame of the main window is answered:
 * the call widget reaches this through the web app, which decides whether it may.
 */
export function initShareCapture(): ShareCapture {
    const capabilities = shareCaptureCapabilities();
    const wayland = process.platform === "linux" && process.env.XDG_SESSION_TYPE === "wayland";
    const hyprland = wayland && hyprlandSockets() ? new HyprlandWatch() : undefined;
    hyprland?.start();
    const capture = new ShareCapture({
        capabilities,
        wayland,
        hyprland,
        displays: () => screen.getAllDisplays().map(hostDisplay),
    });

    ipcMain.handle(SHARE_CAPTURE_CHANNEL, async (ev: IpcMainInvokeEvent, command: unknown) => {
        const mainFrame = global.mainWindow?.webContents.mainFrame;
        if (!mainFrame || ev.senderFrame !== mainFrame) throw new Error("Not allowed");
        switch (command) {
            case "caps":
                return capabilities;
            case "arm": {
                const armed = capture.arm();
                logDiagnostics("share_capture_arm", { armed });
                return { armed };
            }
            case "source":
                return (await capture.source()) ?? null;
            default:
                throw new Error("Unknown share capture command");
        }
    });
    return capture;
}
