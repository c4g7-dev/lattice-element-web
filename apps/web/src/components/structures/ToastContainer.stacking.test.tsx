/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { act, render, screen } from "test-utils-rtl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import ToastContainer, { getOrCreateToastHost, TOAST_HOST_ID } from "./ToastContainer";
import ToastStore from "../../stores/ToastStore";
import { GenericToast } from "@element-hq/web-shared-components";
import PersistedElement, { getOrCreateMasterContainer } from "../views/elements/PersistedElement";
import { SDKContext } from "../../contexts/SDKContext";
import { SDKContextClass } from "../../contexts/SDKContextClass";

/** Whether `a` comes before `b` in the document, which is what is drawn under what for the app's containers. */
const isBefore = (a: Element, b: Element): boolean =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("where toasts are drawn, against a call", () => {
    let app: HTMLDivElement;

    beforeEach(() => {
        document.body.replaceChildren();
        app = document.createElement("div");
        app.id = "matrixchat";
        document.body.appendChild(app);
    });

    afterEach(() => {
        ToastStore.sharedInstance().reset();
        document.body.replaceChildren();
    });

    it("puts the persisted elements straight after the app, also when a dialog's container was there first", () => {
        const dialogs = document.createElement("div");
        dialogs.id = "mx_Dialog_Container";
        document.body.appendChild(dialogs);

        const persisted = getOrCreateMasterContainer();
        expect(app.nextElementSibling).toBe(persisted);
        // What is drawn later is on top: the dialogs are over the call
        expect(isBefore(persisted, dialogs)).toBe(true);
    });

    it("draws a toast outside the app, after the persisted elements and before dialogs and menus", () => {
        const dialogs = document.createElement("div");
        dialogs.id = "mx_Dialog_Container";
        document.body.appendChild(dialogs);
        const persisted = getOrCreateMasterContainer();

        render(<ToastContainer />, { container: app.appendChild(document.createElement("div")) });
        act(() => {
            ToastStore.sharedInstance().addOrReplaceToast({
                key: "t",
                title: "Incoming call",
                component: GenericToast,
                props: { description: "Mira Okafor", primaryLabel: "Accept", onPrimaryClick: () => {} },
                priority: 10,
            });
        });

        const toast = screen.getByRole("alert");
        const host = document.getElementById(TOAST_HOST_ID)!;
        expect(host).toContainElement(toast);
        // Not inside the app, whose whole stacking context is under a call
        expect(app).not.toContainElement(toast);
        expect(persisted.nextElementSibling).toBe(host);
        expect(isBefore(persisted, host)).toBe(true);
        expect(isBefore(host, dialogs)).toBe(true);
        expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    });

    it("puts the toasts under a call that has the whole window for a dialog or menu of its own, and back over it after", async () => {
        const persistKey = "widget_call";
        const dialogs = document.createElement("div");
        dialogs.id = "mx_Dialog_Container";
        document.body.appendChild(dialogs);
        // A call, as the room view keeps it: persisted
        const { unmount: unmountCall } = render(
            <SDKContext.Provider value={SDKContextClass.instance}>
                <PersistedElement persistKey={persistKey}>
                    {/* Stands in for the call's frame, which would load again if it were moved */}
                    <div data-testid="call-frame" />
                </PersistedElement>
            </SDKContext.Provider>,
            { container: app.appendChild(document.createElement("div")) },
        );
        await act(async () => {});
        const persisted = getOrCreateMasterContainer();
        const frame = screen.getByTestId("call-frame");

        render(<ToastContainer />, { container: app.appendChild(document.createElement("div")) });
        act(() => {
            ToastStore.sharedInstance().addOrReplaceToast({
                key: "t",
                title: "Update ready",
                component: GenericToast,
                props: { description: "Lattice 1.12.35-intercom.18", primaryLabel: "Update", onPrimaryClick: () => {} },
                priority: 10,
            });
        });
        const host = document.getElementById(TOAST_HOST_ID)!;
        expect(isBefore(persisted, host)).toBe(true);

        // The call opens its share dialog: it covers the window and is over the toasts
        act(() => void PersistedElement.setOverlay(persistKey, true));
        expect(PersistedElement.hasOverlay()).toBe(true);
        expect(host.nextElementSibling).toBe(persisted);
        expect(isBefore(app, host)).toBe(true);
        expect(isBefore(host, persisted)).toBe(true);
        expect(host).toContainElement(screen.getByRole("alert"));
        // The call's frame was not moved, so it was not loaded again
        expect(persisted).toContainElement(frame);
        expect(screen.getByTestId("call-frame")).toBe(frame);
        expect(app.nextElementSibling).toBe(host);

        // A toast that comes while the dialog is open goes under it too
        act(() => {
            ToastStore.sharedInstance().addOrReplaceToast({
                key: "u",
                title: "Incoming call",
                component: GenericToast,
                props: { description: "Mira Okafor", primaryLabel: "Accept", onPrimaryClick: () => {} },
                priority: 20,
            });
        });
        expect(host.nextElementSibling).toBe(persisted);

        // The dialog closes: the toasts are over the call again
        act(() => void PersistedElement.setOverlay(persistKey, false));
        expect(PersistedElement.hasOverlay()).toBe(false);
        expect(persisted.nextElementSibling).toBe(host);
        expect(isBefore(host, dialogs)).toBe(true);

        // The call goes away while it has the window: the toasts come back over everything
        act(() => void PersistedElement.setOverlay(persistKey, true));
        expect(host.nextElementSibling).toBe(persisted);
        unmountCall();
        act(() => PersistedElement.destroyElement(persistKey));
        expect(PersistedElement.hasOverlay()).toBe(false);
        expect(persisted.nextElementSibling).toBe(host);
    });

    it("keeps the toasts' container after the persisted elements when that container is made later", () => {
        const host = getOrCreateToastHost();
        const persisted = getOrCreateMasterContainer();
        expect(getOrCreateToastHost()).toBe(host);
        expect(persisted.nextElementSibling).toBe(host);
    });
});
