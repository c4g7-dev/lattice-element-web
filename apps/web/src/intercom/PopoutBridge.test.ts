/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, describe, expect, it, vi } from "vitest";
import { type ClientWidgetApi } from "matrix-widget-api";

import { attachPopoutBridge, POPOUT_ACTION } from "./PopoutBridge";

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
    const detail = { action: POPOUT_ACTION, data };
    const ev = { detail, preventDefault: vi.fn() };
    api.emit(`action:${POPOUT_ACTION}`, ev as unknown as CustomEvent);
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { prevented: ev.preventDefault.mock.calls.length > 0, detail };
}

function fakePopout(): NonNullable<NonNullable<Window["electron"]>["intercomPopout"]> {
    return {
        capabilities: vi.fn().mockResolvedValue({ onTop: true }),
        setOnTop: vi.fn().mockImplementation(async (_name: string, on: boolean) => ({ onTop: on })),
    };
}

describe("attachPopoutBridge", () => {
    const location = window.location;
    function setUp(popout = fakePopout()): typeof popout {
        window.electron = { intercomPopout: popout } as unknown as Window["electron"];
        Object.defineProperty(window, "location", { value: new URL(HOST), configurable: true });
        return popout;
    }
    afterEach(() => {
        delete window.electron;
        Object.defineProperty(window, "location", { value: location, configurable: true });
    });

    it("keeps the bundled call's pop-out on top through the desktop app", async () => {
        const popout = setUp();
        const api = fakeApi();
        attachPopoutBridge(api, BUNDLED);
        const caps = await request(api, { op: "caps" });
        expect(caps.prevented).toBe(true);
        expect(api.reply).toHaveBeenLastCalledWith(caps.detail, { onTop: true });
        const on = await request(api, { op: "on_top", name: "intercom-popout-ada", on: true });
        expect(popout.setOnTop).toHaveBeenCalledWith("intercom-popout-ada", true);
        expect(api.reply).toHaveBeenLastCalledWith(on.detail, { onTop: true });
        const off = await request(api, { op: "on_top", name: "intercom-popout-ada", on: false });
        expect(api.reply).toHaveBeenLastCalledWith(off.detail, { onTop: false });
    });

    it("passes on nothing but a window's name and a yes or no", async () => {
        const popout = setUp();
        const api = fakeApi();
        attachPopoutBridge(api, BUNDLED);
        const bad = await request(api, { op: "on_top", name: 3, on: "yes" });
        expect(api.reply).toHaveBeenLastCalledWith(bad.detail, { error: { message: "No window given" } });
        const unknown = await request(api, { op: "close_all" });
        expect(api.reply).toHaveBeenLastCalledWith(unknown.detail, {
            error: { message: "Unknown pop-out operation" },
        });
        expect(popout.setOnTop).not.toHaveBeenCalled();
    });

    it("leaves the action unknown for any other widget, outside the desktop app, and once stopped", async () => {
        const popout = setUp();
        const other = fakeApi();
        attachPopoutBridge(other, "https://evil.example/widgets/element-call/index.html");
        expect((await request(other, { op: "on_top", name: "intercom-popout-ada", on: true })).prevented).toBe(false);
        expect(popout.setOnTop).not.toHaveBeenCalled();

        const stopped = fakeApi();
        attachPopoutBridge(stopped, BUNDLED)();
        expect((await request(stopped, { op: "caps" })).prevented).toBe(false);

        delete window.electron;
        const web = fakeApi();
        attachPopoutBridge(web, BUNDLED);
        expect((await request(web, { op: "caps" })).prevented).toBe(false);
    });
});
