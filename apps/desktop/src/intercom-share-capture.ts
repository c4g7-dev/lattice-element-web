/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    desktopCapturer,
    ipcMain,
    screen,
    type Display,
    type IpcMainInvokeEvent,
    type Streams,
    type WebContents,
    type WebFrameMain,
} from "electron";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import { logDiagnostics } from "./intercom-diagnostics.js";
import { grantDisplayMedia } from "./intercom.js";
import {
    type AppAudioRefusal,
    appAudioProcess,
    applicationLoopbackDeviceId,
    type CapturerWindow,
    hasProcessLoopback,
    listShareApps,
    SHARED_WINDOW_APP,
    type ShareAppList,
    type Win32Lookup,
} from "./intercom-share-apps.js";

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
    /** Whether single apps can be picked: outputs on Linux, apps (process trees) on Windows. */
    appAudio: boolean;
    /** Why they cannot, where it is the system's version: Windows before 10 2004. */
    appAudioReason?: "os-version";
    /**
     * Whether each of several shares' grants is kept apart, by the number the call gives it
     * (`begin`): always, from round 24 on. Before, every request was about the last grant.
     */
    shares?: boolean;
}

/** The most screen shares the call sends at once, as Element Call's `MAX_SCREEN_SHARES`. */
export const MAX_SHARES = 3;

/** A share's number as the call sends it, or undefined where it is not one. */
export function shareNumber(value: unknown): number | undefined {
    return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_SHARES
        ? value
        : undefined;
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
 *    by a second capture of the same source, granted here without the picker. One app's sound
 *    the same way (see intercom-share-apps.ts), from Windows 10 2004 on and where the process
 *    lookup could be loaded (`appLookup`).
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
    appLookup = false,
): ShareCaptureCapabilities {
    if (platform === "win32") {
        const loopback = hasProcessLoopback(release);
        return {
            platform: "windows",
            systemAudio: "live",
            appAudio: loopback && appLookup,
            ...(!loopback && { appAudioReason: "os-version" as const }),
        };
    }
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

/**
 * Whether a share that is on can be captured again from the source the user picked, without the
 * picker, for more than its capture gives now (Lattice 25: a share's quality changed while it runs).
 * Not where the picker is the system's: Wayland's portal, and macOS 15 and later with the system's
 * picker, which bypasses the request handler.
 */
export function canRecapture(
    platform: NodeJS.Platform = process.platform,
    release: string = os.release(),
    useSystemPicker = true,
    wayland = platform === "linux" && process.env.XDG_SESSION_TYPE === "wayland",
): boolean {
    if (platform === "win32") return true;
    if (platform === "linux") return !wayland;
    if (platform === "darwin") return !(useSystemPicker && (macosVersion(release)?.[0] ?? 0) >= 15);
    return false;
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
    private readonly listeners = new Set<(event: HyprlandScreencast, named: boolean) => void>();

    /**
     * Tells of every screencast that starts or ends; `named` where the event is Hyprland 0.50's,
     * which names the monitor.
     */
    public onScreencast(listener: (event: HyprlandScreencast, named: boolean) => void): void {
        this.listeners.add(listener);
    }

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
            for (const listener of this.listeners) listener(event, line.startsWith("screencastv2>>"));
            // The v1 event comes beside the v2 one and knows no name: it keeps the name it has
            this.current = event.active
                ? { ...event, ...(event.name === undefined && this.current.name && { name: this.current.name }) }
                : { active: false };
        }
    }

    /**
     * The shared monitor and how its frames need to be turned, while a monitor is shared: the one
     * of the screencast given, else of the last that started.
     */
    public async monitor(
        cast: HyprlandScreencast = this.current,
    ): Promise<{ name: string; correction: number } | undefined> {
        const { active, kind, name } = cast;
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
    return !!frame && isFrameOf(frame, mainFrame) && isCallUrl(frame.url, mainFrame?.url);
}

/** Whether a URL is of the call this app bundles, beside the main frame's page. */
export function isCallUrl(url: string | undefined, mainUrl: string | undefined): boolean {
    if (!url || !mainUrl) return false;
    try {
        const call = new URL("./widgets/element-call/", mainUrl);
        const parsed = new URL(url);
        // Protocol and host, not origin: the origin of a vector:// URL is "null" for every such URL
        return (
            parsed.protocol === call.protocol && parsed.host === call.host && parsed.pathname.startsWith(call.pathname)
        );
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
 * The sound a second capture of the shared source is granted with: the system's, one process tree's,
 * or none, where only the picture is captured again (its quality changed: see {@link canRecapture}).
 */
export type ArmedAudio = "system" | { pid: number } | "none";

/** What a request armed for is answered with. */
export interface ArmedGrant {
    video: GrantedVideo;
    audio: ArmedAudio;
}

/** What one app's sound needs from the system (Windows). */
export interface AppAudioOptions {
    /** The process lookup, undefined where it could not be loaded. */
    lookup: () => Promise<Win32Lookup | undefined>;
    /** The windows there are, as the picker lists them. */
    windows: () => Promise<CapturerWindow[]>;
    /** This app's main process, never offered: the call would hear itself. */
    ownPid: number;
    /** Where ApplicationFrameHost.exe lives (System32). */
    systemDir: string;
}

/**
 * The shares that are on, as far as this app granted them: each one's source, for a second capture
 * of it with the system's sound or one app's, and what it shows. The call may send several shares,
 * each by its number; a picker the call did not say is for another share (`begin`) is the first's,
 * as every one was before there were several.
 *
 * A grant lives no longer than its share: a second capture without the picker is armed only for a
 * share the call said is on (`started`) and has not said is off (`ended`), and every grant goes
 * with the call ({@link reset}: its frame or the window's page loads anew, the page is gone, or
 * the web app stops the call's widget).
 */
export class ShareCapture {
    private readonly grants = new Map<number, GrantedVideo>();
    /** The shares the call said are on, until it says they are off. */
    private readonly running = new Set<number>();
    private armed: { until: number; audio: ArmedAudio; share: number } | undefined;
    /**
     * The share the next picker is for, as the call said, until when; the first's after it, or once
     * the time is up (a capture that failed before asking leaves no stale number behind).
     */
    private next: { share: number; until: number } | undefined;
    /** On Wayland, with Hyprland: the shares granted, waiting for their screencast to start. */
    private readonly awaitingCast: number[] = [];
    /** On Wayland, with Hyprland: each share's screencast, by the order they started in. */
    private readonly casts = new Map<number, HyprlandScreencast>();

    public constructor(
        private readonly options: {
            capabilities: ShareCaptureCapabilities;
            now?: () => number;
            displays?: () => HostDisplay[];
            wayland?: boolean;
            hyprland?: HyprlandWatch;
            apps?: AppAudioOptions;
            /** Whether the picture of a share can be captured again without the picker. */
            recapture?: boolean;
        },
    ) {
        // The screencast that starts after a share's grant is that share's; one that ends is
        // forgotten by its monitor's name (Hyprland 0.50's events, the only ones that name it)
        options.hyprland?.onScreencast?.((event, named) => {
            if (!named) return;
            if (event.active) {
                const share = this.awaitingCast.shift();
                if (share !== undefined) this.casts.set(share, event);
                return;
            }
            for (const [share, cast] of this.casts)
                if (cast.kind === event.kind && (event.name === undefined || cast.name === event.name)) {
                    this.casts.delete(share);
                    break;
                }
        });
    }

    private now(): number {
        return this.options.now?.() ?? Date.now();
    }

    /** Says that the next picker is for this share (its number); the first's after it. */
    public begin(share: number): void {
        this.next = { share, until: this.now() + ARM_WINDOW_MS };
    }

    /** The call says this share is on: its capture runs and is sent. */
    public started(share: number): void {
        this.running.add(share);
    }

    /**
     * The call says this share is off: stopped, its capture ended, or it failed to start. Its grant
     * is forgotten, and whatever was armed or said for it, so nothing captures its source again
     * without the picker.
     */
    public ended(share: number): void {
        this.running.delete(share);
        this.grants.delete(share);
        this.casts.delete(share);
        const awaiting = this.awaitingCast.indexOf(share);
        if (awaiting >= 0) this.awaitingCast.splice(awaiting, 1);
        if (this.armed?.share === share) this.armed = undefined;
        if (this.next?.share === share) this.next = undefined;
    }

    /**
     * The call is gone: forgets every share's grant, and whatever was armed or said.
     * @returns whether there was anything to forget
     */
    public reset(): boolean {
        const held =
            this.grants.size > 0 || this.running.size > 0 || this.armed !== undefined || this.next !== undefined;
        this.grants.clear();
        this.running.clear();
        this.casts.clear();
        this.awaitingCast.length = 0;
        this.armed = undefined;
        this.next = undefined;
        return held;
    }

    /** Whether a second capture of this share's source may be armed: it is on, and was granted. */
    private isOn(share: number): boolean {
        return this.running.has(share) && this.grants.has(share);
    }

    /**
     * The share a picker that opens now is for, from the call's frame: the one the call said, which
     * holds for this picker only. Any other frame's is the first's, as it always was.
     */
    public takeShare(fromCall: boolean): number {
        const next = this.next;
        this.next = undefined;
        return fromCall && next !== undefined && this.now() <= next.until ? next.share : 1;
    }

    /** Remembers what the picker granted, for this share (the first where not given). */
    public granted(video: Streams["video"], share = 1): void {
        const grant = video && "id" in video && video.id ? { id: video.id, name: video.name ?? "" } : undefined;
        if (grant === undefined) {
            this.grants.delete(share);
            return;
        }
        this.grants.set(share, grant);
        if (this.options.wayland && this.options.hyprland) {
            this.casts.delete(share);
            if (!this.awaitingCast.includes(share)) this.awaitingCast.push(share);
        }
    }

    /** What this system can do, once the process lookup is loaded or failed to. */
    public async capabilities(): Promise<ShareCaptureCapabilities> {
        const base = this.options.capabilities;
        if (base.platform !== "windows" || base.appAudio || base.appAudioReason) return base;
        const lookup = await this.options.apps?.lookup();
        return lookup === undefined ? base : { ...base, appAudio: true };
    }

    /**
     * Has the next request with audio answered with the source granted last for this share (the
     * first where not given) and the system's sound, without the picker, within
     * {@link ARM_WINDOW_MS}.
     * @returns whether it will be
     */
    public arm(share = 1): boolean {
        if (this.options.capabilities.systemAudio !== "live" || !this.isOn(share)) return false;
        this.armed = { until: this.now() + ARM_WINDOW_MS, audio: "system", share };
        return true;
    }

    /**
     * Has the next request without audio answered with the source granted last for this share (the
     * first where not given), without the picker, within {@link ARM_WINDOW_MS}: the call captures the
     * picture again for more than its capture gives now. Only the picture: the share's sound goes on
     * as it was, in a capture of its own.
     * @returns whether it will be
     */
    public armRecapture(share = 1): boolean {
        if (this.options.recapture !== true || this.options.wayland || !this.isOn(share)) return false;
        this.armed = { until: this.now() + ARM_WINDOW_MS, audio: "none", share };
        return true;
    }

    /** The apps with windows that the share dialog can offer, on Windows. */
    public async listApps(): Promise<ShareAppList> {
        const apps = this.options.apps;
        const lookup = (await this.capabilities()).appAudio ? await apps?.lookup() : undefined;
        if (apps === undefined || lookup === undefined) return { supported: false, apps: [] };
        return {
            supported: true,
            apps: listShareApps(await apps.windows(), lookup, apps),
        };
    }

    /**
     * Has the next request with audio answered with the source granted last and the sound of one
     * app, without the picker, within {@link ARM_WINDOW_MS}. The app is named by its program file,
     * or is the app of the shared window ({@link SHARED_WINDOW_APP}); its process is looked up here.
     * @throws where the app is not named as one can be
     */
    public async armApp(app: unknown, share = 1): Promise<{ armed: boolean; reason?: AppAudioRefusal }> {
        const apps = this.options.apps;
        const lookup = (await this.capabilities()).appAudio ? await apps?.lookup() : undefined;
        if (apps === undefined || lookup === undefined) return { armed: false, reason: "unsupported" };
        // A share that is not on has no source to go with
        const found = appAudioProcess(app, this.isOn(share) ? this.grants.get(share)?.id : undefined, lookup, apps);
        if ("refused" in found) return { armed: false, reason: found.refused };
        this.armed = { until: this.now() + ARM_WINDOW_MS, audio: { pid: found.pid }, share };
        return { armed: true };
    }

    /**
     * What to grant a request with at once, where one was armed for it: the source of the share it
     * was armed for. A request with audio takes a grant armed with sound, and one without audio a
     * grant armed for the picture alone. Disarms either way: it answers one request only. Nothing
     * for a share that is no longer on.
     */
    public takeArmed(audioRequested: boolean): ArmedGrant | undefined {
        const armed = this.armed !== undefined && this.armed.until >= this.now() ? this.armed : undefined;
        this.armed = undefined;
        const video = armed && this.isOn(armed.share) ? this.grants.get(armed.share) : undefined;
        if (!armed || !video) return undefined;
        return audioRequested === (armed.audio !== "none") ? { video, audio: armed.audio } : undefined;
    }

    /** What a share that is on shows (the first where not given), as far as this app can tell. */
    public async source(share = 1): Promise<SharedSource | undefined> {
        const displays = this.options.displays?.() ?? [];
        const hyprland = this.options.hyprland;
        if (this.options.wayland) {
            // The portal's picker says nothing of what it shares; Hyprland does. A share's own
            // screencast where it is known, else (one share) the last one that started
            const cast = this.casts.get(share);
            const known = cast !== undefined || this.casts.size > 0 || share > 1;
            const monitor = await (known ? cast && hyprland?.monitor(cast) : hyprland?.monitor())?.catch(
                () => undefined,
            );
            const window = known ? cast?.active === true && cast.kind === "window" : hyprland?.sharesWindow;
            const kind = monitor ? "screen" : window ? "window" : "unknown";
            return { kind, name: "", displays, ...(monitor && { monitor }) };
        }
        const last = this.grants.get(share);
        if (last === undefined) return undefined;
        const prefix = last.id.split(":")[0];
        const kind = prefix === "screen" ? "screen" : prefix === "window" ? "window" : "unknown";
        const displayId = sourceDisplays.get(last.id);
        const display = displayId !== undefined ? displays.find((d) => d.id === displayId) : undefined;
        return { kind, name: last.name, displays, ...(display && { display }) };
    }
}

/**
 * The armed grant a display media request is answered with, if any: only a request from the
 * bundled call's own frame takes one ({@link isCallFrame}); any other frame's neither gets one nor
 * uses it up, and goes to the picker.
 */
export function armedGrantFor(
    capture: Pick<ShareCapture, "takeArmed"> | undefined,
    request: { frame: Parameters<typeof isCallFrame>[0]; audioRequested: boolean },
    mainFrame: Parameters<typeof isCallFrame>[1],
): ArmedGrant | undefined {
    return isCallFrame(request.frame, mainFrame) ? capture?.takeArmed(request.audioRequested) : undefined;
}

/**
 * Answers a request that was armed for: the shared source again, with the system's sound (as the
 * picker's grant has it) or with one process tree's (`applicationLoopback:<pid>`, which Electron
 * passes to Chromium as the audio device; not in its typings).
 */
export function grantArmedDisplayMedia(
    callback: (streams: Streams) => void,
    armed: ArmedGrant,
    platform: NodeJS.Platform = process.platform,
): void {
    if (armed.audio === "none") {
        callback({ video: armed.video });
        return;
    }
    if (armed.audio === "system") {
        grantDisplayMedia(callback, armed.video, true, platform);
        return;
    }
    callback({ video: armed.video, audio: applicationLoopbackDeviceId(armed.audio.pid) as Streams["audio"] });
}

/**
 * Forgets every share's grant when the call that asked for them goes: the window's page or the
 * call's frame starts loading another document (a reload too; not a navigation within the page),
 * the page's process is gone, or the window's contents are destroyed. A call loaded anew starts
 * with no grant at all.
 */
export function forgetSharesWithCall(
    contents: Pick<WebContents, "on" | "mainFrame">,
    capture: Pick<ShareCapture, "reset">,
): void {
    const forget = (why: string): void => {
        if (capture.reset()) logDiagnostics("share_capture_forget", { why });
    };
    contents.on("did-start-navigation", (details) => {
        if (details.isSameDocument) return;
        const mainFrame = contents.mainFrame;
        if (details.isMainFrame) forget("page");
        // The call's frame, by what it shows now or what it is going to
        else if (isCallFrame(details.frame, mainFrame) || isCallUrl(details.url, mainFrame?.url)) forget("call");
    });
    contents.on("render-process-gone", () => forget("gone"));
    contents.on("destroyed", () => forget("closed"));
}

type ShareCaptureCommand =
    | "caps"
    | "arm"
    | "source"
    | "apps"
    | "armApp"
    | "begin"
    | "armRecapture"
    | "started"
    | "ended"
    | "reset";

/** The windows the picker would list, with their apps' icons, small. */
async function capturerWindows(): Promise<CapturerWindow[]> {
    const sources = await desktopCapturer.getSources({
        types: ["window"],
        thumbnailSize: { width: 0, height: 0 },
        fetchWindowIcons: true,
    });
    return sources.map((source) => ({
        id: source.id,
        name: source.name,
        ...(source.appIcon &&
            !source.appIcon.isEmpty() && {
                icon: source.appIcon.resize({ width: 32, height: 32, quality: "good" }).toDataURL(),
            }),
    }));
}

/** The process lookup of Windows, loaded once; undefined where it cannot be. */
function windowsLookup(): (() => Promise<Win32Lookup | undefined>) | undefined {
    if (process.platform !== "win32" || !hasProcessLoopback(os.release())) return undefined;
    let loading: Promise<Win32Lookup | undefined> | undefined;
    return async () => {
        loading ??= import("./intercom-win32.js")
            .then(async ({ loadWin32Lookup }) => loadWin32Lookup())
            .catch((e: unknown) => {
                logDiagnostics("share_app_audio_unavailable", {
                    error: String((e as Error)?.message ?? e).slice(0, 200),
                });
                return undefined;
            });
        return loading;
    };
}

/**
 * Answers the web app's share capture calls. Only the main frame of the main window is answered:
 * the call widget reaches this through the web app, which decides whether it may.
 */
export function initShareCapture(): ShareCapture {
    const capabilities = shareCaptureCapabilities();
    const wayland = process.platform === "linux" && process.env.XDG_SESSION_TYPE === "wayland";
    const hyprland = wayland && hyprlandSockets() ? new HyprlandWatch() : undefined;
    hyprland?.start();
    const lookup = windowsLookup();
    const recapture = canRecapture(process.platform, os.release(), true, wayland);
    const capture = new ShareCapture({
        capabilities,
        wayland,
        recapture,
        hyprland,
        displays: () => screen.getAllDisplays().map(hostDisplay),
        ...(lookup && {
            apps: {
                lookup,
                windows: capturerWindows,
                ownPid: process.pid,
                systemDir: path.win32.join(process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows", "System32"),
            },
        }),
    });

    ipcMain.handle(
        SHARE_CAPTURE_CHANNEL,
        async (ev: IpcMainInvokeEvent, command: unknown, arg?: unknown, shareArg?: unknown) => {
            const mainFrame = global.mainWindow?.webContents.mainFrame;
            if (!mainFrame || ev.senderFrame !== mainFrame) throw new Error("Not allowed");
            // The cases are checked against the commands; anything else the page sends ends in default
            switch (command as ShareCaptureCommand) {
                case "caps":
                    // Each share's grant is kept apart, by the number the call gives it
                    // and the picture of a share that is on can be captured again (round 25)
                    return { ...(await capture.capabilities()), shares: true, recapture };
                case "begin": {
                    const share = shareNumber(arg);
                    if (share === undefined) throw new Error("No share given");
                    capture.begin(share);
                    return {};
                }
                // The call says a share is on, or off; and the web app that the call is gone
                case "started":
                    capture.started(shareNumber(arg) ?? 1);
                    return {};
                case "ended": {
                    const share = shareNumber(arg) ?? 1;
                    capture.ended(share);
                    logDiagnostics("share_capture_ended", { ...(share > 1 && { share }) });
                    return {};
                }
                case "reset":
                    if (capture.reset()) logDiagnostics("share_capture_forget", { why: "widget" });
                    return {};
                case "arm": {
                    const share = shareNumber(arg) ?? 1;
                    const armed = capture.arm(share);
                    logDiagnostics("share_capture_arm", { armed, ...(share > 1 && { share }) });
                    return { armed };
                }
                case "armRecapture": {
                    const share = shareNumber(arg) ?? 1;
                    const armed = capture.armRecapture(share);
                    logDiagnostics("share_capture_arm_recapture", { armed, ...(share > 1 && { share }) });
                    return { armed };
                }
                case "source":
                    return (await capture.source(shareNumber(arg) ?? 1)) ?? null;
                case "apps":
                    return capture.listApps();
                case "armApp": {
                    const share = shareNumber(shareArg) ?? 1;
                    const result = await capture.armApp(arg, share);
                    // Which app is the user's business: only whether it was the shared window's
                    logDiagnostics("share_capture_arm_app", {
                        armed: result.armed,
                        sharedWindow: arg === SHARED_WINDOW_APP,
                        ...(share > 1 && { share }),
                        ...(result.reason && { reason: result.reason }),
                    });
                    return result;
                }
                default:
                    throw new Error("Unknown share capture command");
            }
        },
    );
    return capture;
}
