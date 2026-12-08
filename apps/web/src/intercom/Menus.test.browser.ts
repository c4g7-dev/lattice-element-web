/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * A menu of the app opens in its place: from its first visible picture on it is where it belongs,
 * and it only fades in there (res/themes/intercom/css/_flat.pcss). Compound slid each 12 px
 * towards its place over the fade.
 *
 * This runs in a real browser because it is about what is drawn in each picture. The style sheets
 * are the app's own, compiled as webpack compiles them, and motion is not reduced, as it is not for
 * most people (the browser tests reduce it otherwise).
 */

/// <reference types="@vitest/browser-playwright" />

import { afterAll, beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { cdp, commands, userEvent } from "vitest/browser";
import { createElement, Fragment, type ReactNode, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Menu, MenuItem, TooltipProvider } from "@vector-im/compound-web";

declare module "vitest/browser" {
    interface BrowserCommands {
        compileStyleSheets: (files: string[]) => Promise<string>;
    }
}

let style: HTMLStyleElement;

beforeAll(async () => {
    await cdp().send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
    });
    style = document.createElement("style");
    style.textContent = await commands.compileStyleSheets([
        "./res/css/_index.pcss",
        "./res/themes/dark-custom/css/dark-custom.pcss",
    ]);
    document.head.appendChild(style);
}, 60000);

afterAll(async () => {
    style.remove();
    // As the other browser tests have it (vitest.config.ts)
    await cdp().send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
});

interface Picture {
    time: number;
    /** Where the menu is from its button */
    place: string;
}

/**
 * Calls `measure` after each picture is drawn: a task queued from a frame's animation callbacks
 * runs once that frame has been painted.
 * @returns what stops it
 */
function everyPicture(measure: () => void): () => void {
    let id = 0;
    const frame = (): void => {
        setTimeout(measure, 0);
        id = requestAnimationFrame(frame);
    };
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
}

function opacity(element: Element): number {
    let result = 1;
    for (let e: Element | null = element; e !== null; e = e.parentElement) {
        result *= Number(getComputedStyle(e).opacity);
    }
    return result;
}

/** A menu as the app's are: Compound's, held open by its owner */
function UserMenuLike({ side, align }: { side: "right" | "bottom"; align: "start" }): ReactNode {
    const [open, setOpen] = useState(false);
    const items = createElement(
        Fragment,
        null,
        createElement(MenuItem, { label: "Settings", onSelect: () => {} }),
        createElement(MenuItem, { label: "Sign out", onSelect: () => {} }),
    );
    const trigger = createElement("button", null, "Ada");
    return createElement(Menu, { title: "Ada", side, align, open, onOpenChange: setOpen, trigger, children: items });
}

describe.each([
    // The user menu
    { side: "right", align: "start" },
    // A room's menu in the room list
    { side: "bottom", align: "start" },
] as const)("A menu opened to the $side", ({ side, align }) => {
    it("is drawn where it belongs from its first visible picture on", async () => {
        const frame = document.createElement("div");
        frame.style.cssText = "position: fixed; inset: 0;";
        document.body.appendChild(frame);
        const root = createRoot(frame);
        onTestFinished(() => {
            root.unmount();
            frame.remove();
        });
        const view = createElement(UserMenuLike, { side, align });
        const place = createElement("div", { style: { position: "absolute", left: 300, top: 200 } }, view);
        flushSync(() => root.render(createElement(TooltipProvider, null, place)));

        const button = frame.querySelector("button")!;
        const pictures: Picture[] = [];
        const stop = everyPicture(() => {
            const menu = document.querySelector("[role=menu]");
            if (menu === null || opacity(menu) === 0) return;
            const m = menu.getBoundingClientRect();
            const b = button.getBoundingClientRect();
            pictures.push({
                time: performance.now(),
                place: `${(m.left - b.left).toFixed(1)},${(m.top - b.top).toFixed(1)}`,
            });
        });
        onTestFinished(stop);

        await userEvent.click(button);
        // 300 ms from the first visible picture
        await expect
            .poll(() => (pictures.at(-1)?.time ?? 0) - (pictures[0]?.time ?? 0), { timeout: 3000 })
            .toBeGreaterThan(300);
        stop();

        // It fades in, over more than one picture, in the same place in every one
        expect(pictures.length).toBeGreaterThan(2);
        expect(new Set(pictures.map((p) => p.place))).toEqual(new Set([pictures[0].place]));
        await userEvent.keyboard("{Escape}");
    });
});
