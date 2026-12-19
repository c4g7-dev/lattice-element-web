/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import defaultDispatcher, { type MatrixDispatcher } from "../dispatcher/dispatcher";
import { Action } from "../dispatcher/actions";
import { TimelineRenderingType } from "../contexts/RoomContext";
import { elementOf, isInTextField } from "./FileDrags";

/*
 * What is typed or pasted in an open room with nothing to write in focused goes to the room's
 * composer, as Discord has it. LoggedInView's typing-to-focus and paste-to-focus (upstream's) both
 * go through here: the same choice of composer, focused the same way (FocusSendMessageComposer,
 * at once, which each composer answers by focusing itself).
 *
 * A key typed then goes on to the composer by itself. A paste does not: upstream relied on the
 * browser's paste following the focus, which put the text at the start of the message, and never
 * saw a paste with nothing focused at all (its target is <body>, outside React's root, where its
 * onPaste was). Here the paste is handed to the composer as a paste of its own, with the caret at
 * the end, so that the composer does with it exactly what it does with a paste made in it: files
 * and pictures to its attachment tray (RoomUploadViewModel.initiateViaDataTransfer), text through
 * its own sanitising. Nothing of the paste is taken apart here.
 */

/** The composers what is typed or pasted can go to: the room's own, or the thread's beside it. */
export type ComposerArea = "room" | "thread";

/** Where the user is, as far as the choice of composer goes. */
export interface ComposerPlace {
    /** The part of the room the focus (or the paste) is in; undefined if neither */
    focusArea?: ComposerArea;
    /** The part of the room last clicked or touched; undefined if neither */
    lastPressArea?: ComposerArea;
    /** The thread panel is open */
    threadOpen: boolean;
}

/**
 * The composer that takes what is typed or pasted: the thread's when the thread panel is open and
 * the focus is in it or, the focus telling nothing (nothing focused, the room list), the last click
 * was; otherwise the room's.
 */
export function composerArea({ focusArea, lastPressArea, threadOpen }: ComposerPlace): ComposerArea {
    const area = focusArea ?? lastPressArea ?? "room";
    return area === "thread" && threadOpen ? "thread" : "room";
}

/** What leaves a paste where it was made. */
export interface PasteBlockers {
    /** Made in something that takes text: an input, a text area, editable content */
    inTextField: boolean;
    /** A dialog (the settings layer is one), a menu or a popover is open */
    overlayOpen: boolean;
    /** Text is selected outside the text fields, in the timeline for instance */
    textSelected: boolean;
}

/** Whether a paste stays where it was made, for the browser (which does nothing with it outside a text field). */
export function pasteStaysPut({ inTextField, overlayOpen, textSelected }: PasteBlockers): boolean {
    return inTextField || overlayOpen || textSelected;
}

/** The types of text a composer takes from a paste. */
const TEXT_TYPES = ["text/plain", "text/html", "application/x-element-composer"];

/**
 * What a paste brings, as the composers see it (SendMessageComposer.onPaste, handleClipboardEvent):
 * files win over text, unless the clipboard has rich text too (Office on macOS puts a picture of
 * what was copied beside it). Null when there is nothing a composer takes.
 */
export function clipboardContent(data: DataTransfer | null | undefined): "files" | "text" | null {
    if (!data) return null;
    const types = Array.from(data.types ?? []);
    if (data.files?.length && !types.includes("text/rtf")) return "files";
    if (TEXT_TYPES.some((type) => types.includes(type) && !!data.getData(type))) return "text";
    return null;
}

/** Open dialogs (the settings layer is one), menus and popovers: no paste goes past them. */
const OVERLAYS = [
    ".mx_Dialog_wrapper",
    ".mx_ContextualMenu_wrapper",
    "[role='dialog']",
    "[role='alertdialog']",
    "[role='menu']",
].join(", ");

/** The part of the room an element is in. */
function areaOf(element: Element | null): ComposerArea | undefined {
    if (!element) return undefined;
    if (element.closest(".mx_ThreadView")) return "thread";
    if (element.closest(".mx_RoomView_body, .mx_TimelineCard")) return "room";
    return undefined;
}

/** The text field of a send composer, if `element` is one. */
function composerField(element: Element | null): HTMLElement | null {
    if (!element?.closest(".mx_MessageComposer") || !isInTextField(element)) return null;
    return element as HTMLElement;
}

/**
 * A copy of what a paste brings, which stays readable after the paste: the browser's is emptied
 * once the paste event is over.
 */
export function copyDataTransfer(data: DataTransfer): DataTransfer {
    const copy = new DataTransfer();
    // The kinds of text; the files are taken from `files`
    const textTypes = data.items
        ? Array.from(data.items, (item) => (item.kind === "string" ? item.type : "")).filter(Boolean)
        : Array.from(data.types).filter((type) => type !== "Files");
    for (const type of textTypes) {
        const value = data.getData(type);
        if (value) copy.setData(type, value);
    }
    for (const file of Array.from(data.files)) copy.items.add(file);
    return copy;
}

/**
 * Hands a paste to a composer's focused text field as if it had been made there, the caret at the
 * end of what is written. A composer that leaves a paste of text to the browser (the plain mode of
 * the rich text composer) is given the text as the browser would insert it: a paste event made by
 * a page has no default.
 */
export function pasteIntoField(field: HTMLElement, data: DataTransfer): void {
    const doc = field.ownerDocument;
    const selection = doc.getSelection();
    if (selection) {
        const range = doc.createRange();
        range.selectNodeContents(field);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
        // The composers learn where the caret is from selectionchange, which the browser sends
        // later: the rich text one would paste where its caret was before
        doc.dispatchEvent(new Event("selectionchange"));
    }

    const paste = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    if (field.dispatchEvent(paste)) {
        const text = data.getData("text/plain");
        if (text) doc.execCommand("insertText", false, text);
    }
}

/**
 * The redirection of typing and pasting to the open room's composer, see the top of this file.
 * One for the app's document, while the app is shown (LoggedInView).
 */
export class ComposerRedirect {
    /** The part of the room last clicked or touched; null if it was elsewhere */
    private lastPressArea: ComposerArea | null = null;
    /** While a paste is handed to a composer: that paste is the composer's */
    private handing = false;

    public constructor(
        private readonly doc: Document = document,
        private readonly dispatcher: MatrixDispatcher = defaultDispatcher,
    ) {
        doc.addEventListener("pointerdown", this.onPointerDown, true);
        // In the bubbling phase, after anything in the page that wants the paste for itself
        doc.addEventListener("paste", this.onPaste);
    }

    public dispose(): void {
        this.doc.removeEventListener("pointerdown", this.onPointerDown, true);
        this.doc.removeEventListener("paste", this.onPaste);
    }

    /** The composer for what is typed or pasted at `target`. */
    public contextFor(target: EventTarget | null): TimelineRenderingType {
        const area = composerArea({
            focusArea: areaOf(elementOf(target)) ?? areaOf(this.doc.activeElement),
            lastPressArea: this.lastPressArea ?? undefined,
            threadOpen: !!this.doc.querySelector(".mx_ThreadView"),
        });
        return area === "thread" ? TimelineRenderingType.Thread : TimelineRenderingType.Room;
    }

    /**
     * Focuses the composer for what is typed or pasted at `target`, before the key or the paste
     * goes on (each composer focuses itself when asked, if it is there and enabled).
     */
    public focusComposerFor(target: EventTarget | null): void {
        this.dispatcher.dispatch({ action: Action.FocusSendMessageComposer, context: this.contextFor(target) }, true);
    }

    private onPointerDown = (ev: PointerEvent): void => {
        this.lastPressArea = areaOf(elementOf(ev.target)) ?? null;
    };

    private onPaste = (ev: ClipboardEvent): void => {
        if (this.handing || ev.defaultPrevented || !clipboardContent(ev.clipboardData)) return;
        const selection = this.doc.getSelection();
        const blockers: PasteBlockers = {
            inTextField: isInTextField(ev.target),
            overlayOpen: !!this.doc.querySelector(OVERLAYS),
            textSelected: !!selection && !selection.isCollapsed && selection.toString().trim() !== "",
        };
        if (pasteStaysPut(blockers)) return;

        this.focusComposerFor(ev.target);
        // No composer took the focus: none to write in there (no permission, a replaced room, none)
        const field = composerField(this.doc.activeElement);
        if (!field) return;

        // Or the browser pastes again, into the composer now focused
        ev.preventDefault();
        this.handing = true;
        try {
            pasteIntoField(field, copyDataTransfer(ev.clipboardData!));
        } finally {
            this.handing = false;
        }
    };
}
