/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createEvent, fireEvent } from "@testing-library/dom";

import { installFileDragGuard, isFileDrag, isInTextField, isTextFieldDrag, roomFileDropArea } from "./FileDrags";

const files = { types: ["Files"], dropEffect: "copy" };
const text = { types: ["text/plain"], dropEffect: "move" };

describe("isFileDrag", () => {
    it("knows a drag of files, Firefox's older one too", () => {
        expect(isFileDrag({ types: ["Files"] } as unknown as DataTransfer)).toBe(true);
        expect(isFileDrag({ types: ["application/x-moz-file"] } as unknown as DataTransfer)).toBe(true);
        expect(isFileDrag({ types: ["text/plain", "text/html"] } as unknown as DataTransfer)).toBe(false);
        expect(isFileDrag(null)).toBe(false);
    });
});

describe("isInTextField", () => {
    it("knows the fields and what is in them", () => {
        document.body.innerHTML = `<input id="i"><textarea id="t"></textarea>
            <div contenteditable="true"><span id="s">x</span></div><p id="p">x</p>`;
        expect(isInTextField(document.getElementById("i"))).toBe(true);
        expect(isInTextField(document.getElementById("t"))).toBe(true);
        expect(isInTextField(document.getElementById("s"))).toBe(true);
        expect(isInTextField(document.getElementById("s")!.firstChild)).toBe(true);
        expect(isInTextField(document.getElementById("p"))).toBe(false);
        expect(isInTextField(document.body)).toBe(false);
        expect(isInTextField(null)).toBe(false);
    });
});

describe("roomFileDropArea", () => {
    it("is the app's body, the room list with it", () => {
        document.body.innerHTML = `<div class="mx_MatrixChat"><nav></nav><div class="mx_RoomView"></div></div>`;
        const roomView = document.querySelector<HTMLElement>(".mx_RoomView")!;
        expect(roomFileDropArea(roomView)).toBe(document.querySelector(".mx_MatrixChat"));
    });

    it("is the room itself outside the app, and nothing before it is drawn", () => {
        const roomView = document.createElement("div");
        expect(roomFileDropArea(roomView)).toBe(roomView);
        expect(roomFileDropArea(null)).toBeNull();
    });
});

describe("installFileDragGuard", () => {
    let remove: () => void;
    beforeEach(() => {
        document.body.innerHTML = `<div id="toast">Toast</div><div contenteditable="true"><span id="draft">Hi</span></div>`;
        remove = installFileDragGuard(document);
    });
    afterEach(() => remove());

    it("keeps the browser from opening a file dropped where nothing takes it", () => {
        const toast = document.getElementById("toast")!;
        const over = createEvent.dragOver(toast, { dataTransfer: { ...files } });
        fireEvent(toast, over);
        expect(over.defaultPrevented).toBe(true);
        expect((over as DragEvent).dataTransfer!.dropEffect).toBe("none");

        const drop = createEvent.drop(toast, { dataTransfer: { ...files } });
        fireEvent(toast, drop);
        expect(drop.defaultPrevented).toBe(true);
    });

    it("leaves a drag of text alone", () => {
        const toast = document.getElementById("toast")!;
        const over = createEvent.dragOver(toast, { dataTransfer: { ...text } });
        fireEvent(toast, over);
        expect(over.defaultPrevented).toBe(false);
    });

    it("says a drag that began in a text field is one, until it ends", () => {
        const draft = document.getElementById("draft")!;
        fireEvent.dragStart(draft);
        expect(isTextFieldDrag()).toBe(true);
        fireEvent.dragEnd(draft);
        expect(isTextFieldDrag()).toBe(false);

        fireEvent.dragStart(document.getElementById("toast")!);
        expect(isTextFieldDrag()).toBe(false);
    });
});
