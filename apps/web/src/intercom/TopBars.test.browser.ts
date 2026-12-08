/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * The bars at the top of the window: the room's header and the header of the card in the side
 * panel beside it are one line. Both are --ic-topbar-height high (res/themes/intercom/css/
 * _channels.pcss and _timeline.pcss), with the same hairline under them, so the two rules are at
 * the same height and meet at the panel's border.
 *
 * This runs in a real browser because it is about geometry. The style sheets are the app's own,
 * compiled as webpack compiles them: the bundle's and the theme's, Lattice Dark's base (on which
 * Lattice Midnight is drawn too) and Lattice Light's. The room's header is RoomHeader's markup;
 * each card's header is what BaseCard draws for that card, with the Compound components it uses.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { Form, IconButton, Search, Text, TooltipProvider } from "@vector-im/compound-web";

declare module "vitest/browser" {
    interface BrowserCommands {
        compileStyleSheets: (files: string[]) => Promise<string>;
    }
}

const THEMES = {
    dark: "./res/themes/dark-custom/css/dark-custom.pcss",
    light: "./res/themes/light-custom/css/light-custom.pcss",
} as const;

/** BaseCard's back and close buttons */
const button = (label: string): ReactNode =>
    createElement(IconButton, {
        "size": "28px",
        "kind": "secondary",
        "aria-label": label,
        "children": createElement("svg", { viewBox: "0 0 24 24" }),
    });

/** BaseCard's title, when a card gives it as a string */
const title = (text: string): ReactNode =>
    createElement(
        "div",
        { className: "mx_BaseCard_header_title" },
        createElement(Text, { size: "md", weight: "medium", className: "mx_BaseCard_header_title_heading" }, text),
    );

/** The title of a thread or a widget, with the card's "…" (an AccessibleButton) beside it */
const titleWithOptions = (text: string): ReactNode =>
    createElement(
        "div",
        { className: "mx_BaseCard_header_title" },
        createElement("h4", { className: "mx_Heading_h4 mx_BaseCard_header_title_heading" }, text),
        createElement(
            "div",
            { className: "mx_AccessibleButton mx_BaseCard_header_title_button--option", role: "button" },
            createElement("svg", { viewBox: "0 0 24 24" }),
        ),
    );

/** What each card has in its header: BaseCard puts the back button first and the close button last */
const CARDS: Record<string, { className: string; header: ReactNode[]; below?: string }> = {
    "the notifications": { className: "mx_NotificationPanel", header: [title("Notifications"), button("Close")] },
    "the files": { className: "mx_FilePanel", header: [title("Files"), button("Close")] },
    "the pinned messages": {
        className: "mx_PinnedMessagesCard",
        header: [title("2 Pinned messages"), button("Close")],
    },
    "the extensions": { className: "mx_ExtensionsCard", header: [title("Extensions"), button("Close")] },
    "the threads": { className: "mx_ThreadPanel", header: [title("Threads"), button("Close")] },
    "a thread": {
        className: "mx_ThreadPanel mx_ThreadView",
        header: [button("Threads"), titleWithOptions("Thread"), button("Close")],
    },
    "a widget": { className: "mx_WidgetCard", header: [titleWithOptions("Whiteboard"), button("Close")] },
    "a person's profile": { className: "mx_UserInfo", header: [button("People"), title("Profile"), button("Close")] },
    "the room's info": {
        className: "mx_RoomSummaryCard",
        header: [
            createElement(
                Form.Root,
                { className: "mx_RoomSummaryCard_search" },
                createElement(Search, { name: "room_message_search", placeholder: "Search messages…" }),
            ),
        ],
    },
    "the people": {
        className: "mx_MemberListView",
        header: [title("People"), button("Close")],
        // MemberListHeaderView under the card's header: the search and the invite button
        below: `<header class="mx_MemberListHeaderView" style="display: flex; flex-direction: column; align-items: center">
                    <div class="mx_MemberListHeaderView_container" style="display: flex; gap: 12px">
                        <input class="mx_MemberListHeaderView_search" placeholder="Filter people…">
                    </div>
                    <div class="mx_MemberListHeaderView_label">Joined</div>
                </header>`,
    },
};

let style: HTMLStyleElement | undefined;
let frame: HTMLDivElement | undefined;
let root: Root | undefined;

async function useTheme(file: string): Promise<void> {
    style?.remove();
    style = document.createElement("style");
    style.textContent = await commands.compileStyleSheets(["./res/css/_index.pcss", file]);
    document.head.appendChild(style);
}

afterAll(() => {
    style?.remove();
});

beforeEach(() => {
    return () => {
        root?.unmount();
        root = undefined;
        frame?.remove();
        document.body.style.removeProperty("--roomlist-separator-color");
    };
});

/** The window: the room's view with its header beside the side panel showing `card`, `panelWidth` wide */
function draw(
    card: keyof typeof CARDS,
    panelWidth = 420,
): {
    roomHeader: HTMLElement;
    panel: HTMLElement;
    cardHeader: HTMLElement;
    resize: (width: number) => void;
} {
    const { className, header, below } = CARDS[card];
    frame = document.createElement("div");
    frame.className = "mx_MatrixChat";
    frame.style.cssText = "position: fixed; inset: 0; display: flex;";
    frame.innerHTML = `
        <div class="mx_MainSplit" style="flex: 1; min-width: 0">
            <div class="mx_RoomView_body" style="flex: 1; min-width: 0; display: flex; flex-direction: column">
                <header class="mx_RoomHeader light-panel" style="display: flex; align-items: center; flex: none">
                    <span class="mx_BaseAvatar" style="width: 28px; height: 28px; flex: none; border-radius: 50%"></span>
                    <button type="button" class="mx_RoomHeader_infoWrapper">
                        <div class="mx_RoomHeader_info">
                            <div class="mx_RoomHeader_heading" role="heading" aria-level="1">Harbour</div>
                        </div>
                    </button>
                </header>
                <div style="flex: 1"></div>
            </div>
            <div class="mx_RightPanel_ResizeWrapper" style="position: relative; flex: none; width: ${panelWidth}px">
                <aside class="mx_RightPanel">
                    <div class="mx_BaseCard ${className}">
                        <div class="mx_BaseCard_header" data-slot="header"></div>
                        ${below ?? ""}
                    </div>
                </aside>
            </div>
        </div>`;
    document.body.appendChild(frame);

    const cardHeader = frame.querySelector<HTMLElement>("[data-slot=header]")!;
    root = createRoot(cardHeader);
    flushSync(() => root!.render(createElement(TooltipProvider, null, ...header)));

    const wrapper = frame.querySelector<HTMLElement>(".mx_RightPanel_ResizeWrapper")!;
    return {
        roomHeader: frame.querySelector<HTMLElement>(".mx_RoomHeader")!,
        panel: frame.querySelector<HTMLElement>(".mx_RightPanel")!,
        cardHeader,
        resize: (width) => {
            wrapper.style.width = `${width}px`;
        },
    };
}

const box = (element: Element): DOMRect => element.getBoundingClientRect();

/** Where the rule under a bar is: the top and bottom of its bottom border */
function rule(element: HTMLElement): { top: number; bottom: number; colour: string; style: string } {
    const css = getComputedStyle(element);
    const bottom = box(element).bottom;
    return {
        top: bottom - parseFloat(css.borderBottomWidth),
        bottom,
        colour: css.borderBottomColor,
        style: css.borderBottomStyle,
    };
}

describe.each(Object.entries(THEMES))("The bars at the top of the window, %s theme", (_name, theme) => {
    beforeAll(() => useTheme(theme), 60000);

    describe.each(Object.keys(CARDS))("with %s in the side panel", (card) => {
        it("have their rules at the same height, the same hairline", () => {
            const { roomHeader, cardHeader } = draw(card);
            expect(box(roomHeader).height).toBe(48);
            expect(box(cardHeader).height).toBe(box(roomHeader).height);
            expect(box(cardHeader).top).toBe(box(roomHeader).top);
            expect(rule(cardHeader)).toEqual(rule(roomHeader));
            expect(rule(cardHeader).style).toBe("solid");
            expect(rule(cardHeader).bottom - rule(cardHeader).top).toBe(1);
        });

        it("meet at the panel's border: the room's rule ends where it starts, the card's starts after it", () => {
            const { roomHeader, panel, cardHeader } = draw(card);
            const border = parseFloat(getComputedStyle(panel).borderLeftWidth);
            expect(border).toBe(1);
            expect(box(roomHeader).right).toBe(box(panel).left);
            expect(box(cardHeader).left).toBe(box(panel).left + border);
        });

        it("has what is in the card's header inside it and centred in it", () => {
            const { cardHeader } = draw(card);
            const outer = box(cardHeader);
            // Centred between the header's top and its rule
            const middle = (outer.top + rule(cardHeader).top) / 2;
            const items = [...cardHeader.children];
            expect(items.length).toBe(CARDS[card].header.length);
            for (const item of items) {
                const inner = box(item);
                expect(inner.height).toBeGreaterThan(0);
                expect(inner.top).toBeGreaterThanOrEqual(outer.top);
                expect(inner.bottom).toBeLessThanOrEqual(rule(cardHeader).top);
                expect(inner.top + inner.height / 2).toBeCloseTo(middle, 1);
            }
        });

        it.each([320, 560, 640.5])("stay level while the panel is resized, at %spx", (width) => {
            const { roomHeader, panel, cardHeader, resize } = draw(card);
            resize(width);
            expect(box(panel).width).toBeCloseTo(width, 1);
            expect(rule(cardHeader)).toEqual(rule(roomHeader));
            expect(box(roomHeader).right).toBeCloseTo(box(panel).left, 3);
        });
    });

    it("take the custom theme's hairline, both of them", () => {
        // theme.ts sets a custom theme's colours on body, where _flat.pcss works out the hairline
        document.body.style.setProperty("--roomlist-separator-color", "rgb(1, 2, 3)");
        const { roomHeader, cardHeader } = draw("a thread");
        expect(rule(roomHeader).colour).toBe("rgb(1, 2, 3)");
        expect(rule(cardHeader).colour).toBe("rgb(1, 2, 3)");
    });

    it("draw no second rule under the people's search", () => {
        const { cardHeader } = draw("the people");
        const search = cardHeader.parentElement!.querySelector<HTMLElement>(".mx_MemberListHeaderView")!;
        expect(getComputedStyle(search).borderBottomStyle).toBe("none");
    });
});
