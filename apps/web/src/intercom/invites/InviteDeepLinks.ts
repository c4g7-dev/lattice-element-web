/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import dis from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { MatrixClientPeg } from "../../MatrixClientPeg";
import { parseInviteLink } from "./InviteLinks";

/** The desktop app's side: the link of the last `lattice://invite?url=…`, taken once. */
export interface InviteDeepLinkApi {
    take(): Promise<string | null>;
}

/** Opens "Join with an invite link" filled in with a link. */
type Open = (url: string) => void;

const openJoinDialog: Open = (url) => {
    void import("./JoinInviteDialog").then(({ showJoinInviteDialog }) => showJoinInviteDialog(url));
};

/** Calls back each time the user is signed in and the app is up. */
const onClientStarted = (callback: () => void): void => {
    dis.register((payload) => {
        if (payload.action === Action.ClientStarted) callback();
    });
};

/**
 * `lattice://invite?url=…` on the desktop: the desktop app keeps the link and says that there is
 * one (IPC `latticeInvite`); the web app takes it once the user is signed in and opens "Join with
 * an invite link" with it. A link the app was started with waits for the sign-in.
 * @returns a function that stops listening
 */
export function startInviteDeepLinks(
    api: InviteDeepLinkApi | undefined = window.electron?.latticeInvite,
    subscribe: (listener: () => void) => void = (listener) => window.electron?.on("latticeInvite", listener),
    whenStarted: (callback: () => void) => void = onClientStarted,
    isSignedIn: () => boolean = () => !!MatrixClientPeg.get(),
    open: Open = openJoinDialog,
): () => void {
    if (!api) return () => {};
    let stopped = false;
    const takeAndOpen = (): void => {
        if (stopped || !isSignedIn()) return;
        api.take()
            .then((url) => {
                const link = url ? parseInviteLink(url) : undefined;
                if (link && !stopped) open(link.url);
            })
            .catch(() => {});
    };
    subscribe(takeAndOpen);
    whenStarted(takeAndOpen);
    return () => {
        stopped = true;
    };
}
