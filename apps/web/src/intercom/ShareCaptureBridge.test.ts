/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, describe, expect, it, vi } from "vitest";
import { type ClientWidgetApi } from "matrix-widget-api";

import { attachShareCaptureBridge, SHARE_CAPTURE_ACTION } from "./ShareCaptureBridge";

const HOST = "vector://vector/webapp/";
const BUNDLED = "vector://vector/webapp/widgets/element-call/index.html?widgetId=1#/?roomId=!a";

/** As much of an event emitter as the bridge uses of the widget API. */
function fakeApi(): ClientWidgetApi & { reply: ReturnType<typeof vi.fn> } {
    const listeners = new Map<string, Set<(ev: unknown) => void>>();
    const reply = vi.fn();
    return {
        on: (event: string, listener: (ev: unknown) => void) => {
            if (!listeners.has(event)) listeners.set(event, new Set());
            listeners.get(event)!.add(listener);
        },
        off: (event: string, listener: (ev: unknown) => void) => listeners.get(event)?.delete(listener),
        emit: (event: string, ev: unknown) => listeners.get(event)?.forEach((listener) => listener(ev)),
        transport: { reply },
        reply,
    } as unknown as ClientWidgetApi & { reply: ReturnType<typeof vi.fn> };
}

async function request(api: ClientWidgetApi, data: object): Promise<{ prevented: boolean; detail: object }> {
    const detail = { action: SHARE_CAPTURE_ACTION, data };
    const ev = { detail, preventDefault: vi.fn() };
    api.emit(`action:${SHARE_CAPTURE_ACTION}`, ev as unknown as CustomEvent);
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { prevented: ev.preventDefault.mock.calls.length > 0, detail };
}

function fakeCapture(): NonNullable<NonNullable<Window["electron"]>["intercomShareCapture"]> {
    return {
        capabilities: vi.fn().mockResolvedValue({ platform: "windows", systemAudio: "live", appAudio: false }),
        armSystemAudio: vi.fn().mockResolvedValue({ armed: true }),
        sharedSource: vi.fn().mockResolvedValue(null),
        listApps: vi.fn().mockResolvedValue({
            supported: true,
            apps: [{ key: "tunebox.exe", name: "Tunebox", windows: ["Song - Tunebox"] }],
        }),
        armAppAudio: vi.fn().mockResolvedValue({ armed: true }),
    };
}

describe("attachShareCaptureBridge", () => {
    const location = window.location;
    function setUp(capture = fakeCapture()): typeof capture {
        window.electron = { intercomShareCapture: capture } as unknown as Window["electron"];
        Object.defineProperty(window, "location", { value: new URL(HOST), configurable: true });
        return capture;
    }
    afterEach(() => {
        delete window.electron;
        Object.defineProperty(window, "location", { value: location, configurable: true });
    });

    it("answers the bundled call widget from the desktop app", async () => {
        const capture = setUp();
        const api = fakeApi();
        attachShareCaptureBridge(api, BUNDLED);

        const caps = await request(api, { op: "caps" });
        expect(caps.prevented).toBe(true);
        expect(api.reply).toHaveBeenLastCalledWith(caps.detail, {
            platform: "windows",
            systemAudio: "live",
            appAudio: false,
        });
        const arm = await request(api, { op: "arm_system_audio" });
        expect(capture.armSystemAudio).toHaveBeenCalledOnce();
        expect(api.reply).toHaveBeenLastCalledWith(arm.detail, { armed: true });
        // Nothing the host can say about what is shared
        const source = await request(api, { op: "source" });
        expect(api.reply).toHaveBeenLastCalledWith(source.detail, {});
    });

    it("lists the apps and arms one app's sound, by the name the call gives", async () => {
        const capture = setUp();
        const api = fakeApi();
        attachShareCaptureBridge(api, BUNDLED);
        const list = await request(api, { op: "list_apps" });
        expect(api.reply).toHaveBeenLastCalledWith(list.detail, {
            supported: true,
            apps: [{ key: "tunebox.exe", name: "Tunebox", windows: ["Song - Tunebox"] }],
        });
        const arm = await request(api, { op: "arm_app_audio", app: "tunebox.exe" });
        expect(capture.armAppAudio).toHaveBeenCalledWith("tunebox.exe");
        expect(api.reply).toHaveBeenLastCalledWith(arm.detail, { armed: true });
        // Only a name goes to the desktop app, which looks the process up itself
        const bad = await request(api, { op: "arm_app_audio", app: 400 });
        expect(api.reply).toHaveBeenLastCalledWith(bad.detail, { error: { message: "No app given" } });
        expect(capture.armAppAudio).toHaveBeenCalledOnce();
    });

    it("says single apps are not there with a desktop app from before them", async () => {
        const capture = setUp();
        delete capture.listApps;
        delete capture.armAppAudio;
        const api = fakeApi();
        attachShareCaptureBridge(api, BUNDLED);
        const list = await request(api, { op: "list_apps" });
        expect(api.reply).toHaveBeenLastCalledWith(list.detail, { supported: false, apps: [] });
        const arm = await request(api, { op: "arm_app_audio", app: "tunebox.exe" });
        expect(api.reply).toHaveBeenLastCalledWith(arm.detail, { armed: false, reason: "unsupported" });
    });

    it("names a further share to the desktop app, and the first as before", async () => {
        const capture = setUp();
        capture.beginCapture = vi.fn().mockResolvedValue({});
        const api = fakeApi();
        attachShareCaptureBridge(api, BUNDLED);
        const begin = await request(api, { op: "begin_capture", share: 2 });
        expect(capture.beginCapture).toHaveBeenCalledWith(2);
        expect(api.reply).toHaveBeenLastCalledWith(begin.detail, {});
        await request(api, { op: "arm_system_audio", share: 3 });
        expect(capture.armSystemAudio).toHaveBeenLastCalledWith(3);
        await request(api, { op: "source", share: 2 });
        expect(capture.sharedSource).toHaveBeenLastCalledWith(2);
        await request(api, { op: "arm_app_audio", app: "*", share: 2 });
        expect(capture.armAppAudio).toHaveBeenLastCalledWith("*", 2);
        // Share 1, or a number that is none, is asked about as before
        await request(api, { op: "arm_system_audio", share: 1 });
        expect(capture.armSystemAudio).toHaveBeenLastCalledWith();
        await request(api, { op: "source", share: 9 });
        expect(capture.sharedSource).toHaveBeenLastCalledWith();
        const bad = await request(api, { op: "begin_capture", share: "2" });
        expect(api.reply).toHaveBeenLastCalledWith(bad.detail, { error: { message: "No share given" } });
    });

    it("arms a share's picture again for its quality, and says no with a desktop app from before", async () => {
        const capture = setUp();
        capture.armRecapture = vi.fn().mockResolvedValue({ armed: true });
        const api = fakeApi();
        attachShareCaptureBridge(api, BUNDLED);
        const first = await request(api, { op: "arm_recapture" });
        expect(capture.armRecapture).toHaveBeenLastCalledWith();
        expect(api.reply).toHaveBeenLastCalledWith(first.detail, { armed: true });
        await request(api, { op: "arm_recapture", share: 2 });
        expect(capture.armRecapture).toHaveBeenLastCalledWith(2);

        delete capture.armRecapture;
        const before = await request(api, { op: "arm_recapture" });
        expect(api.reply).toHaveBeenLastCalledWith(before.detail, { armed: false });
    });

    it("says when a share is on and off, and forgets every grant once the call's widget stops", async () => {
        const capture = setUp();
        capture.shareStarted = vi.fn().mockResolvedValue({});
        capture.shareEnded = vi.fn().mockResolvedValue({});
        capture.forgetShares = vi.fn().mockResolvedValue({});
        const api = fakeApi();
        const stop = attachShareCaptureBridge(api, BUNDLED);
        const on = await request(api, { op: "share_started" });
        expect(capture.shareStarted).toHaveBeenLastCalledWith(1);
        expect(api.reply).toHaveBeenLastCalledWith(on.detail, {});
        await request(api, { op: "share_started", share: 3 });
        expect(capture.shareStarted).toHaveBeenLastCalledWith(3);
        await request(api, { op: "share_ended", share: 3 });
        expect(capture.shareEnded).toHaveBeenLastCalledWith(3);
        await request(api, { op: "share_ended", share: 9 });
        expect(capture.shareEnded).toHaveBeenLastCalledWith(1);
        expect(capture.forgetShares).not.toHaveBeenCalled();

        // Closed or hung up: nothing of the call's shares may be used again
        stop();
        expect(capture.forgetShares).toHaveBeenCalledTimes(1);
        expect((await request(api, { op: "share_started" })).prevented).toBe(false);
        expect(capture.shareStarted).toHaveBeenCalledTimes(2);
    });

    it("leaves a further share's picker unknown with a desktop app from before several shares", async () => {
        setUp();
        const api = fakeApi();
        attachShareCaptureBridge(api, BUNDLED);
        const begin = await request(api, { op: "begin_capture", share: 2 });
        expect(api.reply).toHaveBeenLastCalledWith(begin.detail, {
            error: { message: "Unknown share capture operation" },
        });
    });

    it("answers a failure and an unknown request with an error", async () => {
        const capture = setUp();
        vi.mocked(capture.sharedSource).mockRejectedValue(new Error("Not allowed"));
        const api = fakeApi();
        attachShareCaptureBridge(api, BUNDLED);
        const failed = await request(api, { op: "source" });
        expect(api.reply).toHaveBeenLastCalledWith(failed.detail, { error: { message: "Not allowed" } });
        const unknown = await request(api, { op: "exec" });
        expect(api.reply).toHaveBeenLastCalledWith(unknown.detail, {
            error: { message: "Unknown share capture operation" },
        });
    });

    it("leaves the action unknown for any other widget, and outside the desktop app", async () => {
        const capture = setUp();
        const api = fakeApi();
        attachShareCaptureBridge(api, "https://evil.example/widgets/element-call/index.html");
        expect((await request(api, { op: "arm_system_audio" })).prevented).toBe(false);
        expect(capture.armSystemAudio).not.toHaveBeenCalled();
        expect((await request(api, { op: "arm_app_audio", app: "tunebox.exe" })).prevented).toBe(false);
        expect(capture.armAppAudio).not.toHaveBeenCalled();

        delete window.electron;
        const web = fakeApi();
        attachShareCaptureBridge(web, BUNDLED);
        expect((await request(web, { op: "caps" })).prevented).toBe(false);
    });

    it("stops answering when the widget stops", async () => {
        const capture = setUp();
        const api = fakeApi();
        attachShareCaptureBridge(api, BUNDLED)();
        expect((await request(api, { op: "caps" })).prevented).toBe(false);
        expect(capture.capabilities).not.toHaveBeenCalled();
    });
});
