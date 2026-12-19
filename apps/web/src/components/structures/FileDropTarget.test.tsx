/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, fireEvent, createEvent } from "test-utils-rtl";
import { useMockedViewModel } from "@element-hq/web-shared-components";

import FileDropTarget from "./FileDropTarget.tsx";
import { RoomUploadContext, type RoomUploadViewModel } from "../../viewmodels/room/RoomUploadViewModel.tsx";
import { installFileDragGuard } from "../../intercom/FileDrags.ts";

vi.mock("../../../res/img/upload-big.svg", () => ({ default: "image-file-stub" }));

function FileDropTargetWrapped({
    element,
    mayDragAndDropFile = false,
    onFileDrop,
    overlayContainer,
}: {
    element: HTMLDivElement;
    mayDragAndDropFile?: boolean;
    onFileDrop: RoomUploadViewModel["initiateViaDataTransfer"];
    overlayContainer?: HTMLElement;
}) {
    const mockVm = useMockedViewModel<
        { mayDragAndDropFile: boolean },
        Pick<RoomUploadViewModel, "initiateViaDataTransfer">
    >({ mayDragAndDropFile }, { initiateViaDataTransfer: onFileDrop });
    return (
        <RoomUploadContext.Provider value={mockVm as RoomUploadViewModel}>
            <FileDropTarget parent={element} overlayContainer={overlayContainer} />
        </RoomUploadContext.Provider>
    );
}

describe("FileDropTarget", () => {
    it("should render nothing when idle", () => {
        const element = document.createElement("div");
        const onFileDrop = vi.fn();

        const { asFragment } = render(
            <FileDropTargetWrapped element={element} mayDragAndDropFile onFileDrop={onFileDrop} />,
        );
        expect(asFragment()).toMatchSnapshot();
    });

    it("should render drop file prompt on mouse over with file if permissions allow", () => {
        const element = document.createElement("div");
        const onFileDrop = vi.fn();
        const { asFragment } = render(
            <FileDropTargetWrapped element={element} mayDragAndDropFile onFileDrop={onFileDrop} />,
        );
        fireEvent.dragEnter(element, {
            dataTransfer: {
                types: ["Files"],
            },
        });
        expect(asFragment()).toMatchSnapshot();
    });

    it("should not render drop file prompt on mouse over with file if permissions do not allow", () => {
        const element = document.createElement("div");
        const onFileDrop = vi.fn();
        const { asFragment } = render(<FileDropTargetWrapped element={element} onFileDrop={onFileDrop} />);
        fireEvent.dragEnter(element, {
            dataTransfer: {
                types: ["Files"],
            },
        });
        expect(asFragment()).toMatchSnapshot();
    });
    // Lattice: RoomView takes the drags of the whole window and draws the overlay over the whole room
    it("draws the drop file prompt where it is asked to", () => {
        const element = document.createElement("div");
        const room = document.createElement("div");
        document.body.append(element, room);
        const { container } = render(
            <FileDropTargetWrapped element={element} mayDragAndDropFile onFileDrop={vi.fn()} overlayContainer={room} />,
        );
        fireEvent.dragEnter(element, { dataTransfer: { types: ["Files"] } });
        expect(room.querySelector(".mx_FileDropTarget")).not.toBeNull();
        expect(container.querySelector(".mx_FileDropTarget")).toBeNull();
        element.remove();
        room.remove();
    });

    it("hands dropped files to the upload view model, the tray's entry point", () => {
        const element = document.createElement("div");
        const onFileDrop = vi.fn();
        render(<FileDropTargetWrapped element={element} mayDragAndDropFile onFileDrop={onFileDrop} />);
        const drop = createEvent.drop(element, { dataTransfer: { types: ["Files"] } });
        fireEvent(element, drop);
        expect(onFileDrop).toHaveBeenCalledExactlyOnceWith((drop as DragEvent).dataTransfer);
        expect(drop.defaultPrevented).toBe(true);
    });

    // Lattice: text moved within a composer is the browser's to drop; refusing it stopped the move
    it("leaves text dragged from a text field to the browser", () => {
        const removeGuard = installFileDragGuard(document);
        const element = document.createElement("div");
        element.innerHTML = '<div contenteditable="true"><span>Hello</span></div>';
        document.body.appendChild(element);
        const onFileDrop = vi.fn();
        const { container } = render(
            <FileDropTargetWrapped element={element} mayDragAndDropFile onFileDrop={onFileDrop} />,
        );
        const text = element.querySelector("span")!;
        try {
            fireEvent.dragStart(text);
            const over = createEvent.dragOver(text, { dataTransfer: { types: ["text/plain"], dropEffect: "move" } });
            fireEvent(text, over);
            expect(over.defaultPrevented).toBe(false);
            fireEvent.dragEnd(text);

            // A drag from elsewhere is refused as it always was
            const other = createEvent.dragOver(text, { dataTransfer: { types: ["text/plain"], dropEffect: "move" } });
            fireEvent(text, other);
            expect(other.defaultPrevented).toBe(true);
            expect(container.querySelector(".mx_FileDropTarget")).toBeNull();
        } finally {
            removeGuard();
            element.remove();
        }
    });
});
