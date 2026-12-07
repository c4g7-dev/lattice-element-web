/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * The bars at the foot of the window: the user panel under the room list and the composer under
 * the chat are one line, as high as each other at rest and as far from the window's bottom
 * (res/themes/intercom/css/_channels.pcss names the height and the gap).
 *
 * This runs in a real browser because it is about geometry. The style sheets are the app's own,
 * compiled as webpack compiles them (the compileStyleSheets command of vitest.config.ts): the
 * bundle's and Lattice Dark's. The user panel is the real view of shared-components. The
 * composer is MessageComposer's markup at rest, in a room the user can write in: the upload
 * button, the text field, the buttons after it (26px each, as the app draws them).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { TooltipProvider } from "@vector-im/compound-web";
import type * as SharedComponents from "@element-hq/web-shared-components";
import type { UserPanelViewModel, UserPanelViewSnapshot } from "@element-hq/web-shared-components";

declare module "vitest/browser" {
    interface BrowserCommands {
        compileStyleSheets: (files: string[]) => Promise<string>;
    }
}

const AT_REST: UserPanelViewSnapshot = {
    userId: "@ada:example.org",
    displayName: "Ada",
    presence: "online",
    muted: false,
    deafened: false,
};

const IN_CALL: UserPanelViewSnapshot = {
    ...AT_REST,
    call: {
        roomName: "Lounge",
        reconnecting: false,
        cameraOn: false,
        screenSharing: false,
        canShareScreen: true,
        controllable: true,
    },
};

function viewModel(snapshot: UserPanelViewSnapshot): UserPanelViewModel {
    const nothing = (): void => {};
    return {
        getSnapshot: () => snapshot,
        subscribe: () => nothing,
        onToggleMute: nothing,
        onToggleDeafen: nothing,
        onOpenSettings: nothing,
        onOpenProfile: nothing,
        onToggleCamera: nothing,
        onToggleScreenShare: nothing,
        onOpenShareSettings: nothing,
        onLeaveCall: nothing,
        onStayInCall: nothing,
        onJumpToCall: nothing,
        onConnectionDetails: nothing,
        onOpenDiagnostics: nothing,
    };
}

/** MessageComposer at rest; `lines` lines of text in its field */
function composerMarkup(lines: number): string {
    const text =
        lines > 0 ? Array.from({ length: lines }, (_, i) => `<div>Line ${i + 1}</div>`).join("") : "<div><br></div>";
    const button = (className: string): string =>
        `<button type="button" class="${className}" style="width: 26px; height: 26px; padding: 0"></button>`;
    return `
        <div class="mx_MessageComposer" role="region">
            <div class="mx_MessageComposer_wrapper">
                <div class="mx_MessageComposer_row">
                    ${button("mx_IntercomComposerUpload")}
                    <div class="mx_SendMessageComposer">
                        <div class="mx_BasicMessageComposer">
                            <div class="mx_BasicMessageComposer_input" contenteditable="true">${text}</div>
                        </div>
                    </div>
                    <div class="mx_MessageComposer_actions">${button("mx_MessageComposer_button")}${button("mx_MessageComposer_button")}</div>
                </div>
            </div>
        </div>`;
}

let shared: typeof SharedComponents;
let style: HTMLStyleElement;
let frame: HTMLDivElement;
let root: Root | undefined;

beforeAll(async () => {
    // shared-components' bundle reads process.env (emojibase), which webpack fills in for the app
    (globalThis as { process?: unknown }).process ??= { env: {} };
    shared = await import("@element-hq/web-shared-components");
    style = document.createElement("style");
    style.textContent = await commands.compileStyleSheets([
        "./res/css/_index.pcss",
        "./res/themes/dark-custom/css/dark-custom.pcss",
    ]);
    document.head.appendChild(style);
}, 60000);

afterAll(() => {
    style.remove();
});

beforeEach(() => {
    return () => {
        root?.unmount();
        root = undefined;
        frame?.remove();
        document.documentElement.style.fontSize = "";
    };
});

/** The window's frame: the room list with the user panel at its foot beside the chat with the composer at its foot */
function draw(o: { snapshot?: UserPanelViewSnapshot; lines?: number; rootFontSize?: string; compact?: boolean } = {}): {
    panel: HTMLElement;
    nameRow: HTMLElement;
    composer: HTMLElement;
} {
    if (o.rootFontSize) document.documentElement.style.fontSize = o.rootFontSize;
    frame = document.createElement("div");
    frame.className = o.compact ? "mx_MatrixChat mx_MatrixChat_useCompactLayout" : "mx_MatrixChat";
    frame.style.cssText = "position: fixed; inset: 0; display: flex;";
    frame.innerHTML = `
        <nav class="mx_RoomListPanel" style="flex: none; width: 300px; display: flex; flex-direction: column;">
            <div style="flex: 1"></div>
            <div data-slot="user-panel"></div>
        </nav>
        <div class="mx_RoomView_body" style="flex: 1; min-width: 0; display: flex; flex-direction: column;">
            <div style="flex: 1"></div>
            ${composerMarkup(o.lines ?? 0)}
        </div>`;
    document.body.appendChild(frame);

    const slot = frame.querySelector<HTMLElement>("[data-slot=user-panel]")!;
    slot.style.display = "contents";
    root = createRoot(slot);
    const view = createElement(shared.UserPanelView, { vm: viewModel(o.snapshot ?? AT_REST) });
    flushSync(() =>
        root!.render(
            createElement(
                shared.I18nContext.Provider,
                { value: new shared.I18nApi() },
                createElement(TooltipProvider, null, view),
            ),
        ),
    );

    const panel = frame.querySelector<HTMLElement>("[data-testid=intercom-user-panel]")!;
    return {
        panel,
        // The row with the name: the last of the panel's own, under the call's strip if there is one
        nameRow: panel.lastElementChild as HTMLElement,
        composer: frame.querySelector<HTMLElement>(".mx_MessageComposer_wrapper")!,
    };
}

const box = (element: HTMLElement): DOMRect => element.getBoundingClientRect();

describe("The bars at the foot of the window", () => {
    it("are as high as each other at rest, level at the top and at the bottom", () => {
        const { panel, nameRow, composer } = draw();
        expect(box(panel).height).toBe(52);
        expect(box(composer).height).toBe(box(panel).height);
        expect(box(composer).top).toBe(box(panel).top);
        expect(box(composer).bottom).toBe(box(panel).bottom);
        expect(box(nameRow).height).toBe(52);
    });

    it("are as far from the window's bottom as each other", () => {
        const { panel, composer } = draw();
        // The frame fills the window
        const windowBottom = box(frame).bottom;
        expect(windowBottom - box(panel).bottom).toBe(8);
        expect(windowBottom - box(composer).bottom).toBe(8);
    });

    it.each(["13px", "20px", "24px"])("stay level with the font size at %s", (rootFontSize) => {
        const { panel, composer } = draw({ rootFontSize });
        // The panel's height follows the text in it, the composer's follows the panel's
        expect(box(panel).height).toBeGreaterThanOrEqual(52);
        expect(box(composer).height).toBeCloseTo(box(panel).height, 1);
        expect(box(composer).top).toBeCloseTo(box(panel).top, 1);
        expect(box(composer).bottom).toBeCloseTo(box(panel).bottom, 1);
    });

    it("stay level in the compact layout", () => {
        const { panel, composer } = draw({ compact: true });
        expect(box(composer).height).toBe(box(panel).height);
        expect(box(composer).top).toBe(box(panel).top);
    });

    it("during a call: the call's strip goes on top of the panel, the row with the name stays level with the composer", () => {
        const { panel, nameRow, composer } = draw({ snapshot: IN_CALL });
        expect(box(panel).height).toBeGreaterThan(box(composer).height);
        expect(box(nameRow).height).toBe(box(composer).height);
        expect(box(nameRow).top).toBe(box(composer).top);
        expect(box(panel).bottom).toBe(box(composer).bottom);
    });

    it("the composer grows upwards from the line with more text, its bottom where it was", () => {
        const { panel, composer } = draw({ lines: 3 });
        expect(box(composer).height).toBeGreaterThan(box(panel).height);
        expect(box(composer).bottom).toBe(box(panel).bottom);
    });
});
