/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * Paste and drop anywhere in an open room (ComposerRedirect, FileDrags, FileDropTarget), in a real
 * browser: its own focus, selection, clipboard, editing and drags decide whether they work. A real
 * Ctrl+C / Ctrl+V goes through Chromium's own paste, which would paste a second time into the
 * composer once it is focused if the redirection did not stop it.
 *
 * The window is the app's frame drawn with its own class names and style sheets: the room list, and
 * the room with its header, timeline, composer and side panel. FileDropTarget, RoomUploadViewModel
 * and the attachment tray are the app's own. The composers stand in for the real ones (which do not
 * load in the browser project): the room's handles its pastes as SendMessageComposer does (files to
 * the upload view model, text where the caret is), the thread's leaves a paste of text to the
 * browser as the plain mode of the rich text composer does. ComposerRedirect.test.tsx hands pastes
 * to the real SendMessageComposer.
 */

/// <reference types="@vitest/browser-playwright" />

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { type IEventRelation, type MatrixClient, type Room, THREAD_RELATION_TYPE } from "matrix-js-sdk/src/matrix";

import FileDropTarget from "../components/structures/FileDropTarget";
import { RoomUploadContext, RoomUploadViewModel } from "../viewmodels/room/RoomUploadViewModel";
import defaultDispatcher, { MatrixDispatcher } from "../dispatcher/dispatcher";
import { Action } from "../dispatcher/actions";
import { type ActionPayload } from "../dispatcher/payloads";
import { TimelineRenderingType } from "../contexts/RoomContext";
import { ComposerApi } from "../modules/ComposerApi";
import ContentMessages from "../ContentMessages";
import { AttachmentTrayStore, attachmentTrayKey } from "./attachments/AttachmentTrayStore";
import { ComposerRedirect } from "./ComposerRedirect";
import { installFileDragGuard, roomFileDropArea } from "./FileDrags";

// The app's modules read process.env when they load, which webpack fills in for the app
vi.hoisted(() => {
    (globalThis as { process?: unknown }).process ??= { env: {} };
});

declare module "vitest/browser" {
    interface BrowserCommands {
        compileStyleSheets: (files: string[]) => Promise<string>;
    }
}

const ROOM_ID = "!lounge:example.org";
const THREAD: IEventRelation = { rel_type: THREAD_RELATION_TYPE.name, event_id: "$root" };
const tray = AttachmentTrayStore.instance;

let style: HTMLStyleElement;
let frame: HTMLDivElement;
let root: Root | undefined;
let redirect: ComposerRedirect;
let removeGuard: () => void;
let dispatcherRef: string;
let stopListening: (() => void) | undefined;
const viewModels: RoomUploadViewModel[] = [];

beforeAll(async () => {
    style = document.createElement("style");
    style.textContent = await commands.compileStyleSheets([
        "./res/css/_index.pcss",
        "./res/themes/dark-custom/css/dark-custom.pcss",
    ]);
    document.head.appendChild(style);
    // The media repository's limits are not asked for: every file is small enough
    vi.spyOn(ContentMessages.sharedInstance(), "filterUploadable").mockImplementation(async (files) => files);
}, 60000);

afterAll(() => {
    style.remove();
    vi.restoreAllMocks();
});

function viewModel(relation?: IEventRelation): RoomUploadViewModel {
    const room = { roomId: ROOM_ID, maySendMessage: () => true, on: () => {}, off: () => {} } as unknown as Room;
    const client = { isGuest: () => false } as unknown as MatrixClient;
    const type = relation ? TimelineRenderingType.Thread : TimelineRenderingType.Room;
    const vm = new RoomUploadViewModel(
        room,
        client,
        type,
        defaultDispatcher,
        undefined,
        relation,
        () => {},
        new ComposerApi(new MatrixDispatcher()),
    );
    viewModels.push(vm);
    return vm;
}

/** The window: the room list beside the room, the side panel showing a thread or the member list. */
function draw(panel: "thread" | "members" = "thread"): void {
    frame = document.createElement("div");
    frame.className = "mx_MatrixChat";
    frame.style.cssText = "position: fixed; inset: 0; display: flex;";
    frame.innerHTML = `
        <nav class="mx_LeftPanel" style="flex: none; width: 240px; display: flex; flex-direction: column;">
            <input class="search" aria-label="Search">
            <button class="tile">General</button>
            <span class="source">Hello</span>
        </nav>
        <div class="mx_RoomView" tabindex="-1">
            <div class="mx_MainSplit">
                <div class="mx_RoomView_body">
                    <header class="mx_RoomHeader" style="height: 56px">Lounge</header>
                    <main class="mx_RoomView_timeline" data-slot="room-drop">
                        <div class="mx_RoomView_messagePanel" tabindex="-1" style="flex: 1">
                            <p class="message">Some message</p>
                        </div>
                    </main>
                    <div class="mx_MessageComposer">
                        <div class="roomField" contenteditable="true" tabindex="0">draft</div>
                    </div>
                </div>
                <aside class="mx_RightPanel" style="width: 260px; position: relative">
                    ${
                        panel === "thread"
                            ? `<div class="mx_ThreadView" style="position: relative; height: 100%">
                                <div class="threadTimeline" tabindex="-1" style="height: 200px">Reply</div>
                                <div class="mx_MessageComposer">
                                    <div class="threadField" contenteditable="true" tabindex="0">thread</div>
                                </div>
                            </div>`
                            : `<div class="mx_MemberListView" style="height: 100%"><button class="member">Ada</button></div>`
                    }
                </aside>
            </div>
        </div>`;
    document.body.appendChild(frame);
    const toasts = document.createElement("div");
    toasts.className = "toasts";
    toasts.textContent = "A toast";
    frame.after(toasts);

    const roomVm = viewModel();
    const roomField = q(".roomField");
    // As the rich text composer's model, the caret is where selectionchange last said it was
    // (the browser says so later than the selection changes); at the start until then
    let caret: Range | null = null;
    const onSelectionChange = (): void => {
        const selection = document.getSelection();
        if (selection?.rangeCount && roomField.contains(selection.getRangeAt(0).startContainer)) {
            caret = selection.getRangeAt(0).cloneRange();
        }
    };
    document.addEventListener("selectionchange", onSelectionChange);
    stopListening = () => document.removeEventListener("selectionchange", onSelectionChange);
    // As SendMessageComposer: files to the upload view model, text at the caret
    roomField.addEventListener("paste", (ev) => {
        ev.preventDefault();
        const data = ev.clipboardData!;
        if (data.files.length && !data.types.includes("text/rtf")) {
            void roomVm.initiateViaDataTransfer(data);
            return;
        }
        const range = caret ?? document.createRange();
        if (!caret) range.setStart(roomField, 0);
        range.insertNode(document.createTextNode(data.getData("text/plain")));
    });

    const roomView = q(".mx_RoomView");
    const thread = frame.querySelector<HTMLElement>(".mx_ThreadView");
    const threadVm = thread ? viewModel(THREAD) : undefined;
    root = createRoot(q("[data-slot='room-drop']").appendChild(document.createElement("div")));
    flushSync(() =>
        root!.render(
            <>
                <RoomUploadContext.Provider value={roomVm}>
                    <FileDropTarget parent={roomFileDropArea(roomView)} overlayContainer={roomView} />
                </RoomUploadContext.Provider>
                {thread && threadVm && (
                    <RoomUploadContext.Provider value={threadVm}>
                        <FileDropTarget parent={thread} />
                    </RoomUploadContext.Provider>
                )}
            </>,
        ),
    );
}

const q = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!;

beforeEach(() => {
    tray.reset();
    redirect = new ComposerRedirect(document, defaultDispatcher);
    removeGuard = installFileDragGuard(document);
    // Each composer focuses itself when asked, as the real ones do
    dispatcherRef = defaultDispatcher.register((payload: ActionPayload) => {
        if (payload.action !== Action.FocusSendMessageComposer) return;
        document
            .querySelector<HTMLElement>(
                payload.context === TimelineRenderingType.Thread ? ".threadField" : ".roomField",
            )
            ?.focus();
    });
    return async () => {
        // The tray asks for its composer's focus later (addFiles): not in the next test, which
        // would lose its selection to it
        await new Promise((resolve) => setTimeout(resolve, 0));
        redirect.dispose();
        removeGuard();
        stopListening?.();
        defaultDispatcher.unregister(dispatcherRef);
        root?.unmount();
        root = undefined;
        viewModels.splice(0).forEach((vm) => vm.dispose());
        frame?.nextElementSibling?.remove();
        frame?.remove();
        document.getSelection()?.removeAllRanges();
        tray.reset();
    };
});

function clipboard(o: { text?: string; files?: File[] }): DataTransfer {
    const data = new DataTransfer();
    if (o.text !== undefined) data.setData("text/plain", o.text);
    for (const file of o.files ?? []) data.items.add(file);
    return data;
}

function paste(target: EventTarget, data: DataTransfer): ClipboardEvent {
    const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

/** Leaves `field`'s caret at its start, once the browser has said so. */
async function caretAtStart(field: HTMLElement): Promise<void> {
    field.focus();
    const range = document.createRange();
    range.setStart(field, 0);
    const heard = new Promise((resolve) => document.addEventListener("selectionchange", resolve, { once: true }));
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    await heard;
}

const picture = (name = "shot.png"): File => new File([new Uint8Array(16)], name, { type: "image/png" });

/** Puts text on the system's clipboard with a real Ctrl+C. */
async function copyText(): Promise<void> {
    const range = document.createRange();
    range.selectNodeContents(q(".source"));
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    await userEvent.keyboard("{Control>}c{/Control}");
    document.getSelection()!.removeAllRanges();
}

/** A file dragged in from outside the window and dropped on `target`. */
function dropFile(target: Element, file: File): DragEvent {
    const dataTransfer = clipboard({ files: [file] });
    const init = { dataTransfer, bubbles: true, cancelable: true };
    target.dispatchEvent(new DragEvent("dragenter", init));
    target.dispatchEvent(new DragEvent("dragover", init));
    const drop = new DragEvent("drop", init);
    target.dispatchEvent(drop);
    return drop;
}

const names = (key: string): string[] => tray.getAttachments(key).map((attachment) => attachment.file.name);

describe("Paste anywhere in an open room", () => {
    it("pastes text from the focused timeline at the end of the room's composer", async () => {
        draw();
        // The composer's caret left at the start of its draft, and heard of
        await caretAtStart(q(".roomField"));
        q(".mx_RoomView_messagePanel").focus();
        const event = paste(q(".message"), clipboard({ text: " Hello" }));

        expect(event.defaultPrevented).toBe(true);
        expect(q(".roomField").textContent).toBe("draft Hello");
        expect(document.activeElement).toBe(q(".roomField"));
    });

    it("puts a picture pasted from the focused timeline in the room's tray", async () => {
        draw();
        q(".mx_RoomView_messagePanel").focus();
        paste(q(".mx_RoomView_messagePanel"), clipboard({ files: [picture()], text: "shot.png" }));

        await expect.poll(() => names(ROOM_ID)).toEqual(["shot.png"]);
        expect(q(".roomField").textContent).toBe("draft");
    });

    it("takes a real Ctrl+V with the timeline focused, and pastes once", async () => {
        draw();
        await caretAtStart(q(".roomField"));
        await copyText();
        q(".mx_RoomView_messagePanel").focus();
        await userEvent.keyboard("{Control>}v{/Control}");
        expect(q(".roomField").textContent).toBe("draftHello");
    });

    it("takes a real Ctrl+V with nothing focused", async () => {
        draw();
        await copyText();
        (document.activeElement as HTMLElement | null)?.blur();
        expect(document.activeElement).toBe(document.body);
        await userEvent.keyboard("{Control>}v{/Control}");
        expect(q(".roomField").textContent).toBe("draftHello");
    });

    it("leaves a paste in the search box there", async () => {
        draw();
        await copyText();
        const search = q(".search") as HTMLInputElement;
        await userEvent.click(page.elementLocator(search));
        await userEvent.keyboard("{Control>}v{/Control}");
        expect(search.value).toBe("Hello");
        expect(q(".roomField").textContent).toBe("draft");
    });

    it("pastes into the thread's composer from the thread, as the browser would insert it", () => {
        draw("thread");
        q(".threadTimeline").focus();
        paste(q(".threadTimeline"), clipboard({ text: " Hello" }));
        expect(q(".threadField").textContent).toBe("thread Hello");
        expect(q(".roomField").textContent).toBe("draft");
    });
});

describe("Drop anywhere in an open room", () => {
    it.each([
        ["the header", ".mx_RoomHeader"],
        ["the timeline", ".message"],
        ["the composer", ".roomField"],
        ["the room list", ".tile"],
    ])("puts a file dropped on %s in the room's tray", async (_name, selector) => {
        draw();
        const drop = dropFile(q(selector), picture("a.png"));
        expect(drop.defaultPrevented).toBe(true);
        await expect.poll(() => names(ROOM_ID)).toEqual(["a.png"]);
        expect(names(attachmentTrayKey(ROOM_ID, THREAD))).toEqual([]);
    });

    it("puts a file dropped on the side panel in the room's tray", async () => {
        draw("members");
        dropFile(q(".member"), picture("b.png"));
        await expect.poll(() => names(ROOM_ID)).toEqual(["b.png"]);
    });

    it("puts a file dropped on the thread in the thread's tray", async () => {
        draw("thread");
        dropFile(q(".threadTimeline"), picture("c.png"));
        await expect.poll(() => names(attachmentTrayKey(ROOM_ID, THREAD))).toEqual(["c.png"]);
        expect(names(ROOM_ID)).toEqual([]);
    });

    it("draws the overlay over the whole room while a file is dragged over the room list", () => {
        draw("members");
        const tile = q(".tile");
        const dataTransfer = clipboard({ files: [picture()] });
        flushSync(() => tile.dispatchEvent(new DragEvent("dragenter", { dataTransfer, bubbles: true })));

        const overlay = document.querySelector(".mx_RoomView > .mx_FileDropTarget");
        expect(overlay).not.toBeNull();
        const room = q(".mx_RoomView").getBoundingClientRect();
        const drawn = overlay!.getBoundingClientRect();
        expect([drawn.x, drawn.y, drawn.width, drawn.height]).toEqual([room.x, room.y, room.width, room.height]);

        flushSync(() => tile.dispatchEvent(new DragEvent("dragleave", { dataTransfer, bubbles: true })));
        expect(document.querySelector(".mx_FileDropTarget")).toBeNull();
    });

    it("keeps the browser from opening a file dropped where nothing takes it", () => {
        draw();
        const toast = q(".toasts");
        const dataTransfer = clipboard({ files: [picture()] });
        const over = new DragEvent("dragover", { dataTransfer, bubbles: true, cancelable: true });
        toast.dispatchEvent(over);
        expect(over.defaultPrevented).toBe(true);
        expect(dataTransfer.dropEffect).toBe("none");
        expect(names(ROOM_ID)).toEqual([]);
    });

    it("lets text be dragged within the composer", async () => {
        draw();
        const field = q(".roomField");
        field.innerHTML = `<span class="moved">DRAG</span> middle words here <span class="end">end</span>`;
        field.style.cssText = "font-size: 20px; width: 500px";
        field.focus();
        const range = document.createRange();
        range.selectNodeContents(q(".moved"));
        document.getSelection()!.removeAllRanges();
        document.getSelection()!.addRange(range);

        await userEvent.dragAndDrop(page.elementLocator(q(".moved")), page.elementLocator(q(".end")));

        expect(field.textContent).not.toMatch(/^DRAG/);
        expect(field.textContent).toContain("DRAG");
        expect(document.querySelector(".mx_FileDropTarget")).toBeNull();
    });
});
