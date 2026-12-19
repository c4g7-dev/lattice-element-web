/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, waitFor } from "test-utils-rtl";
import { createTestClient, getRoomContext, mkStubRoom } from "test-utils";
import { initOnce } from "@vector-im/matrix-wysiwyg";

import { clipboardContent, ComposerRedirect, composerArea, copyDataTransfer, pasteStaysPut } from "./ComposerRedirect";
import defaultDispatcher, { type MatrixDispatcher } from "../dispatcher/dispatcher";
import { Action } from "../dispatcher/actions";
import { type ActionPayload } from "../dispatcher/payloads";
import { TimelineRenderingType } from "../contexts/RoomContext";
import SendMessageComposer from "../components/views/rooms/SendMessageComposer";
import MatrixClientContext from "../contexts/MatrixClientContext";
import { ScopedRoomContextProvider } from "../contexts/ScopedRoomContext";
import { SDKContext } from "../contexts/SDKContext";
import { SDKContextClass } from "../contexts/SDKContextClass";
import { RoomUploadContextProvider } from "../viewmodels/room/RoomUploadViewModel";
import { MessageComposerUrlPreviewViewModel } from "../viewmodels/composer/MessageComposerUrlPreviewViewModel";
import { UrlPreviewApi } from "../modules/UrlPreviewApi";
import { MatrixClientPeg } from "../MatrixClientPeg";
import ContentMessages from "../ContentMessages";
import { AttachmentTrayStore } from "./attachments/AttachmentTrayStore";
import { addTextToComposer } from "../components/views/rooms/__mocks__/composer";
import { SendWysiwygComposer } from "../components/views/rooms/wysiwyg_composer";
import { createMocks } from "../components/views/rooms/wysiwyg_composer/__mocks__";
import { aboveLeftOf } from "../components/structures/ContextMenu";

function clipboard(o: { text?: string; html?: string; rtf?: string; files?: File[] }): DataTransfer {
    const data = new DataTransfer();
    if (o.text !== undefined) data.setData("text/plain", o.text);
    if (o.html !== undefined) data.setData("text/html", o.html);
    if (o.rtf !== undefined) data.setData("text/rtf", o.rtf);
    for (const file of o.files ?? []) data.items.add(file);
    return data;
}

const picture = (): File => new File([new Uint8Array(8)], "shot.png", { type: "image/png" });

function paste(target: EventTarget, data: DataTransfer): ClipboardEvent {
    const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

describe("composerArea", () => {
    it.each([
        // focus, last press, thread open → composer
        [undefined, undefined, false, "room"],
        [undefined, undefined, true, "room"],
        ["thread", undefined, true, "thread"],
        ["room", "thread", true, "room"],
        [undefined, "thread", true, "thread"],
        [undefined, "thread", false, "room"],
        [undefined, "room", true, "room"],
    ] as const)(
        "focus in %s, last click in %s, thread open %s: the %s's",
        (focusArea, lastPressArea, threadOpen, area) => {
            expect(composerArea({ focusArea, lastPressArea, threadOpen })).toBe(area);
        },
    );
});

describe("pasteStaysPut", () => {
    const none = { inTextField: false, overlayOpen: false, textSelected: false };
    it("goes on with nothing in its way", () => expect(pasteStaysPut(none)).toBe(false));
    it.each(["inTextField", "overlayOpen", "textSelected"] as const)("stays when %s", (blocker) =>
        expect(pasteStaysPut({ ...none, [blocker]: true })).toBe(true),
    );
});

describe("clipboardContent", () => {
    it("takes files over text, as the composers do", () => {
        expect(clipboardContent(clipboard({ files: [picture()], text: "shot.png" }))).toBe("files");
    });

    it("takes text when rich text comes with the files (Office's picture of the text)", () => {
        expect(clipboardContent(clipboard({ files: [picture()], text: "Hello", rtf: "{\\rtf1 Hello}" }))).toBe("text");
    });

    it("takes plain text and HTML alone", () => {
        expect(clipboardContent(clipboard({ text: "Hello" }))).toBe("text");
        expect(clipboardContent(clipboard({ html: "<b>Hello</b>" }))).toBe("text");
    });

    it("has nothing for an empty clipboard", () => {
        expect(clipboardContent(clipboard({ text: "" }))).toBeNull();
        expect(clipboardContent(null)).toBeNull();
    });
});

describe("copyDataTransfer", () => {
    it("keeps the text and the files", () => {
        const file = picture();
        const copy = copyDataTransfer(clipboard({ text: "a", html: "<i>a</i>", files: [file] }));
        expect(copy.getData("text/plain")).toBe("a");
        expect(copy.getData("text/html")).toBe("<i>a</i>");
        expect(Array.from(copy.files)).toEqual([file]);
    });
});

describe("ComposerRedirect", () => {
    let page: HTMLElement;
    let redirect: ComposerRedirect;
    /** What each stand-in composer received as pastes */
    let received: { area: string; text: string; files: number; caretAtEnd: boolean }[];
    let dispatcher: MatrixDispatcher;
    let dispatched: ActionPayload[];

    /** A composer that handles its pastes itself, as SendMessageComposer does */
    function composerMarkup(area: string, enabled = true): string {
        return `<div class="mx_MessageComposer"><div class="field" data-area="${area}" tabindex="0" ${
            enabled ? 'contenteditable="true"' : ""
        }>draft</div></div>`;
    }

    function build(o: { thread?: boolean; roomComposer?: boolean; threadComposer?: boolean } = {}): void {
        page.innerHTML = `
            <nav class="roomList"><button class="tile">General</button><input class="search"></nav>
            <div class="mx_RoomView" tabindex="-1">
                <div class="mx_RoomView_body">
                    <header class="mx_RoomHeader"><button class="headerButton">Info</button></header>
                    <div class="timeline" tabindex="-1"><p class="message">Some message</p></div>
                    ${o.roomComposer === false ? "" : composerMarkup("room")}
                </div>
                ${
                    o.thread
                        ? `<aside class="mx_ThreadView"><div class="threadTimeline" tabindex="-1">Reply</div>${
                              o.threadComposer === false ? "" : composerMarkup("thread")
                          }</aside>`
                        : ""
                }
            </div>`;
        for (const field of page.querySelectorAll<HTMLElement>(".field[contenteditable]")) {
            field.addEventListener("paste", (ev) => {
                ev.preventDefault();
                const data = ev.clipboardData!;
                const selection = document.getSelection()!;
                received.push({
                    area: field.dataset.area!,
                    text: data.getData("text/plain"),
                    files: data.files.length,
                    caretAtEnd:
                        selection.isCollapsed &&
                        field.contains(selection.focusNode) &&
                        selection.focusOffset ===
                            (selection.focusNode === field ? field.childNodes.length : field.textContent!.length),
                });
            });
        }
    }

    const q = (selector: string): HTMLElement => page.querySelector<HTMLElement>(selector)!;

    beforeEach(() => {
        page = document.createElement("div");
        document.body.appendChild(page);
        received = [];
        dispatched = [];
        // Each composer focuses itself when asked, as SendMessageComposer and the rich text one do
        dispatcher = {
            dispatch: (payload: ActionPayload) => {
                dispatched.push(payload);
                if (payload.action !== Action.FocusSendMessageComposer) return;
                const area = payload.context === TimelineRenderingType.Thread ? "thread" : "room";
                page.querySelector<HTMLElement>(`.field[contenteditable][data-area="${area}"]`)?.focus();
            },
        } as unknown as MatrixDispatcher;
        redirect = new ComposerRedirect(document, dispatcher);
    });

    afterEach(() => {
        redirect.dispose();
        page.remove();
        document.getSelection()?.removeAllRanges();
    });

    it("hands a paste made in the timeline to the room's composer, the caret at its end", () => {
        build();
        q(".timeline").focus();
        const event = paste(q(".message"), clipboard({ text: "Hello" }));

        expect(received).toEqual([{ area: "room", text: "Hello", files: 0, caretAtEnd: true }]);
        expect(document.activeElement).toBe(q(".field"));
        // The browser does not paste it a second time
        expect(event.defaultPrevented).toBe(true);
    });

    it("hands it pictures and files", () => {
        build();
        q(".timeline").focus();
        paste(q(".timeline"), clipboard({ files: [picture()], text: "shot.png" }));
        expect(received).toEqual([expect.objectContaining({ area: "room", files: 1 })]);
    });

    it("takes a paste made with nothing focused, on <body>", () => {
        build();
        (document.activeElement as HTMLElement | null)?.blur();
        paste(document.body, clipboard({ text: "Hello" }));
        expect(received).toEqual([expect.objectContaining({ area: "room", text: "Hello" })]);
    });

    it("takes a paste made with a room in the list focused, and one with a header button", () => {
        build();
        q(".tile").focus();
        paste(q(".tile"), clipboard({ text: "a" }));
        q(".headerButton").focus();
        paste(q(".headerButton"), clipboard({ text: "b" }));
        expect(received.map((r) => r.text)).toEqual(["a", "b"]);
    });

    it("leaves a paste in a text field where it is", () => {
        build();
        q(".search").focus();
        const event = paste(q(".search"), clipboard({ text: "Hello" }));
        expect(received).toEqual([]);
        expect(event.defaultPrevented).toBe(false);
        expect(dispatched).toEqual([]);
    });

    it("leaves it alone while a dialog or a menu is open", () => {
        build();
        for (const overlay of ['<div class="mx_Dialog_wrapper"></div>', '<div role="menu"></div>']) {
            const element = document.createElement("div");
            element.innerHTML = overlay;
            document.body.appendChild(element);
            const event = paste(document.body, clipboard({ text: "Hello" }));
            element.remove();
            expect(event.defaultPrevented).toBe(false);
        }
        expect(received).toEqual([]);
    });

    it("leaves it alone while text of the timeline is selected", () => {
        build();
        const range = document.createRange();
        range.selectNodeContents(q(".message"));
        document.getSelection()!.removeAllRanges();
        document.getSelection()!.addRange(range);
        const event = paste(q(".message"), clipboard({ text: "Hello" }));
        expect(event.defaultPrevented).toBe(false);
        expect(received).toEqual([]);
    });

    it("does nothing in a room without a composer, and lets the browser have the paste", () => {
        build({ roomComposer: false });
        q(".timeline").focus();
        const event = paste(q(".timeline"), clipboard({ text: "Hello" }));
        expect(event.defaultPrevented).toBe(false);
        expect(received).toEqual([]);
    });

    it("does nothing with an empty clipboard", () => {
        build();
        q(".timeline").focus();
        paste(q(".timeline"), clipboard({}));
        expect(dispatched).toEqual([]);
    });

    describe("with a thread open", () => {
        it("pastes into the thread's composer when the focus is in the thread", () => {
            build({ thread: true });
            q(".threadTimeline").focus();
            paste(q(".threadTimeline"), clipboard({ text: "Hello" }));
            expect(received).toEqual([expect.objectContaining({ area: "thread" })]);
        });

        it("pastes into the thread's composer after a click in it that left the focus elsewhere", () => {
            build({ thread: true });
            q(".threadTimeline").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
            q(".mx_RoomView").focus();
            paste(q(".mx_RoomView"), clipboard({ text: "Hello" }));
            expect(received).toEqual([expect.objectContaining({ area: "thread" })]);
        });

        it("pastes into the room's composer when the focus is in the room's timeline", () => {
            build({ thread: true });
            q(".threadTimeline").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
            q(".timeline").focus();
            paste(q(".timeline"), clipboard({ text: "Hello" }));
            expect(received).toEqual([expect.objectContaining({ area: "room" })]);
        });

        it("pastes into the room's composer after a click in the room list", () => {
            build({ thread: true });
            q(".threadTimeline").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
            q(".tile").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
            q(".tile").focus();
            paste(q(".tile"), clipboard({ text: "Hello" }));
            expect(received).toEqual([expect.objectContaining({ area: "room" })]);
        });

        it("does not paste into the room's composer when the thread has none", () => {
            build({ thread: true, threadComposer: false });
            q(".threadTimeline").focus();
            const event = paste(q(".threadTimeline"), clipboard({ text: "Hello" }));
            expect(event.defaultPrevented).toBe(false);
            expect(received).toEqual([]);
        });

        it("forgets a click in a thread that was closed since", () => {
            build({ thread: true });
            q(".threadTimeline").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
            q(".mx_ThreadView").remove();
            (document.activeElement as HTMLElement | null)?.blur();
            paste(document.body, clipboard({ text: "Hello" }));
            expect(received).toEqual([expect.objectContaining({ area: "room" })]);
        });

        it("sends typing to the same composer", () => {
            build({ thread: true });
            q(".threadTimeline").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
            redirect.focusComposerFor(document.body);
            expect(dispatched).toEqual([
                { action: Action.FocusSendMessageComposer, context: TimelineRenderingType.Thread },
            ]);
        });
    });

    it("inserts the text as the browser would for a composer that leaves pastes to it", () => {
        build();
        const field = q(".field");
        // The plain mode of the rich text composer: no paste handler of its own for text
        const bare = field.cloneNode(true) as HTMLElement;
        field.replaceWith(bare);
        const execCommand = vi.fn().mockReturnValue(true);
        Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
        try {
            q(".timeline").focus();
            paste(q(".timeline"), clipboard({ text: "Hello" }));
            expect(execCommand).toHaveBeenCalledWith("insertText", false, "Hello");
        } finally {
            delete (document as Partial<Document>).execCommand;
        }
    });
});

describe("ComposerRedirect with the composer", () => {
    const client = createTestClient();
    vi.spyOn(MatrixClientPeg, "get").mockReturnValue(client);
    const room = mkStubRoom("!paste:example.org", "Paste", client);
    const urlPreviewVm = new MessageComposerUrlPreviewViewModel({
        client,
        visible: false,
        showTooltips: false,
        moduleUrlPreviewApi: new UrlPreviewApi(),
    });
    afterAll(() => urlPreviewVm.dispose());
    let redirect: ComposerRedirect;

    beforeEach(() => {
        localStorage.clear();
        AttachmentTrayStore.instance.reset();
        vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:preview");
        vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
        vi.spyOn(ContentMessages.sharedInstance(), "filterUploadable").mockImplementation(async (files) => files);
        redirect = new ComposerRedirect(document, defaultDispatcher);
    });

    afterEach(() => {
        redirect.dispose();
        AttachmentTrayStore.instance.reset();
    });

    function renderRoom(): HTMLElement {
        const { container } = render(
            <div className="mx_RoomView_body">
                <div className="timeline" tabIndex={-1}>
                    Some message
                </div>
                <div className="mx_MessageComposer">
                    <MatrixClientContext.Provider value={client}>
                        <ScopedRoomContextProvider
                            {...getRoomContext(room, { timelineRenderingType: TimelineRenderingType.Room })}
                        >
                            <RoomUploadContextProvider>
                                <SendMessageComposer
                                    room={room}
                                    urlPreviewVm={urlPreviewVm}
                                    toggleStickerPickerOpen={() => {}}
                                />
                            </RoomUploadContextProvider>
                        </ScopedRoomContextProvider>
                    </MatrixClientContext.Provider>
                </div>
            </div>,
            {
                wrapper: ({ children }) => (
                    <SDKContext.Provider value={SDKContextClass.instance}>{children}</SDKContext.Provider>
                ),
            },
        );
        return container;
    }

    it("puts pasted text after what is written", () => {
        const container = renderRoom();
        addTextToComposer(container, "Hello ");
        const timeline = container.querySelector<HTMLElement>(".timeline")!;
        timeline.focus();

        act(() => {
            paste(timeline, clipboard({ text: "world" }));
        });

        const field = container.querySelector(".mx_BasicMessageComposer_input")!;
        expect(field.textContent).toBe("Hello world");
        expect(document.activeElement).toBe(field);
    });

    it("puts a pasted picture in the composer's tray", async () => {
        const container = renderRoom();
        const timeline = container.querySelector<HTMLElement>(".timeline")!;
        timeline.focus();
        const shot = picture();

        act(() => {
            paste(timeline, clipboard({ files: [shot] }));
        });

        await waitFor(() =>
            expect(AttachmentTrayStore.instance.getAttachments(room.roomId)).toEqual([
                expect.objectContaining({ file: shot, kind: "image" }),
            ]),
        );
        expect(container.querySelector(".mx_BasicMessageComposer_input")!.textContent).toBe("");
    });
});

describe("ComposerRedirect with the rich text composer", () => {
    let redirect: ComposerRedirect;
    let mocks: ReturnType<typeof createMocks>;

    beforeAll(async () => {
        await initOnce();
        mocks = createMocks();
    }, 10000);

    beforeEach(() => {
        redirect = new ComposerRedirect(document, defaultDispatcher);
    });

    afterEach(() => redirect.dispose());

    it("puts pasted text after what is written, wherever its caret was left", async () => {
        const { container } = render(
            <div className="mx_RoomView_body">
                <div className="timeline" tabIndex={-1}>
                    Some message
                </div>
                <div className="mx_MessageComposer">
                    <MatrixClientContext.Provider value={mocks.mockClient}>
                        <ScopedRoomContextProvider {...mocks.defaultRoomContext}>
                            <RoomUploadContextProvider>
                                <SendWysiwygComposer
                                    onChange={vi.fn()}
                                    onSend={vi.fn()}
                                    isRichTextEnabled={true}
                                    initialContent="Hello"
                                    menuPosition={aboveLeftOf({ top: 0, bottom: 0, right: 0 })}
                                />
                            </RoomUploadContextProvider>
                        </ScopedRoomContextProvider>
                    </MatrixClientContext.Provider>
                </div>
            </div>,
        );
        const field = await waitFor(() => {
            const textbox = container.querySelector<HTMLElement>('[role="textbox"]');
            expect(textbox).toHaveAttribute("contentEditable", "true");
            expect(textbox).toHaveFocus();
            return textbox!;
        });
        // The editor's caret left at the start of what is written
        const start = document.createRange();
        start.setStart(field, 0);
        start.collapse(true);
        document.getSelection()!.removeAllRanges();
        document.getSelection()!.addRange(start);
        document.dispatchEvent(new Event("selectionchange"));

        const timeline = container.querySelector<HTMLElement>(".timeline")!;
        timeline.focus();
        act(() => {
            paste(timeline, clipboard({ text: " world" }));
        });

        await waitFor(() => expect(field.textContent).toBe("Hello world"));
        expect(field).toHaveFocus();
    });
});
