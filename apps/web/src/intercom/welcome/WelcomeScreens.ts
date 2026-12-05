/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import Modal from "../../Modal";
import { SDKContextClass } from "../../contexts/SDKContextClass";
import { UPDATE_SELECTED_SPACE } from "../../stores/spaces";
import type SpaceStore from "../../stores/spaces/SpaceStore";
import ToastStore from "../../stores/ToastStore";
import { WelcomeOnce } from "./WelcomeOnce";
import { showWelcomeDialog } from "./WelcomeDialog";

let running: WelcomeOnce | undefined;

/** Whether a call is ringing: its toast is up (`call_…`, IncomingCallToast and IncomingLegacyCallToast). */
function isCallRinging(): boolean {
    return ToastStore.sharedInstance()
        .getToasts()
        .some((toast) => toast.key.startsWith("call_"));
}

/** Starts showing the welcome screens of spaces as they are opened (see WelcomeOnce). */
export function startWelcomeScreens(client: MatrixClient): void {
    stopWelcomeScreens();
    // The space store is asked for only after the first sync, not started early for this
    const spaceStore = (): SpaceStore => SDKContextClass.instance.spaceStore;
    running = new WelcomeOnce(client, {
        activeSpace: () => spaceStore().activeSpace,
        onActiveSpaceChange: (listener) => {
            const store = spaceStore();
            store.on(UPDATE_SELECTED_SPACE, listener);
            return () => store.off(UPDATE_SELECTED_SPACE, listener);
        },
        isBusy: () => Modal.hasDialogs() || isCallRinging(),
        show: (space) => void showWelcomeDialog(client, space),
        storage: window.localStorage,
        now: Date.now,
    });
    try {
        running.start();
    } catch (error) {
        // Welcome screens are an extra: the app starts without them
        logger.warn("Lattice welcome: could not start the welcome screens", error);
        running = undefined;
    }
}

export function stopWelcomeScreens(): void {
    running?.stop();
    running = undefined;
}
