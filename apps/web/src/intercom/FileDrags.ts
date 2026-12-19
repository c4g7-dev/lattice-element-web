/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * Files dragged into the window, as Discord takes them: dropped anywhere on the open room or on the
 * room list, they go to the room's attachment tray (FileDropTarget does that, listening on the
 * whole of the app's body, see {@link roomFileDropArea}). This file has what it needs besides:
 * - what a drag of files is;
 * - text dragged in a composer (moved within it) is left to the browser: FileDropTarget refused
 *   every drag that was not one of files, and with it the text's move;
 * - a file dropped where nothing takes it (a dialog, a toast, a room you can't write in, no room)
 *   is not opened by the browser nor navigated to.
 */

/**
 * Whether a drag carries files, as a drag from the system's file manager does (Firefox gave them
 * its own type for a while).
 */
export function isFileDrag(dataTransfer: DataTransfer | null | undefined): boolean {
    if (!dataTransfer) return false;
    const types = Array.from(dataTransfer.types ?? []);
    return types.includes("Files") || types.includes("application/x-moz-file");
}

/** Whether a node is in something the user writes in: an input, a text area, editable content. */
export function isInTextField(node: EventTarget | null | undefined): boolean {
    const element = elementOf(node);
    if (!element) return false;
    if (element.closest("input, textarea, select")) return true;
    return (element as HTMLElement).isContentEditable === true || !!element.closest('[contenteditable="true"]');
}

/** The element a node is or is in. */
export function elementOf(node: EventTarget | null | undefined): Element | null {
    if (!node || typeof (node as Node).nodeType !== "number") return null;
    return (node as Node).nodeType === Node.ELEMENT_NODE ? (node as Element) : (node as Node).parentElement;
}

/** Whether the drag on its way started in a text field of this window: text moved in a composer. */
let dragFromTextField = false;

/**
 * Whether the drag on its way started in a text field of this window: text being moved in (or out
 * of) a composer. Such a drag is the browser's to drop, never a drop of files.
 */
export function isTextFieldDrag(): boolean {
    return dragFromTextField;
}

/**
 * The element whose drags the open room takes as its own: the app's whole body (the space bar, the
 * room list and the room), as Discord takes a file dropped anywhere in its window. The room's
 * `roomView` element if it is not in the app (a test, a room drawn on its own).
 */
export function roomFileDropArea(roomView: HTMLElement | null): HTMLElement | null {
    return roomView?.closest<HTMLElement>(".mx_MatrixChat") ?? roomView;
}

/**
 * Listens on `doc` for what this file says: where a drag starts, and the drags of files that
 * nothing took. To be called once, while the app is shown.
 * @returns A function that stops it.
 */
export function installFileDragGuard(doc: Document = document): () => void {
    const onDragStart = (ev: DragEvent): void => {
        dragFromTextField = isInTextField(ev.target);
    };
    const onDragEnd = (): void => {
        dragFromTextField = false;
    };
    // Whatever was not taken on its way here (FileDropTarget stops what it takes) has nowhere to
    // go: the browser is told so, rather than left to open the file or navigate to it
    const onDragOver = (ev: DragEvent): void => {
        if (ev.defaultPrevented || !isFileDrag(ev.dataTransfer)) return;
        ev.preventDefault();
        ev.dataTransfer!.dropEffect = "none";
    };
    const onDrop = (ev: DragEvent): void => {
        if (ev.defaultPrevented || !isFileDrag(ev.dataTransfer)) return;
        ev.preventDefault();
    };

    doc.addEventListener("dragstart", onDragStart, true);
    doc.addEventListener("dragend", onDragEnd, true);
    doc.addEventListener("dragover", onDragOver);
    doc.addEventListener("drop", onDrop);
    return () => {
        doc.removeEventListener("dragstart", onDragStart, true);
        doc.removeEventListener("dragend", onDragEnd, true);
        doc.removeEventListener("dragover", onDragOver);
        doc.removeEventListener("drop", onDrop);
        dragFromTextField = false;
    };
}
