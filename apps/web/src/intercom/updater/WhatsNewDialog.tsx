/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import { useCreateAutoDisposedViewModel, WhatsNewView } from "@element-hq/web-shared-components";

import { _t } from "../../languageHandler";
import Modal from "../../Modal";
import BaseDialog from "../../components/views/dialogs/BaseDialog";
import { type UpdaterReleaseNotes } from "./Updater";
import { type BundledPicture } from "./BundledPicture";
import { WhatsNewViewModel } from "../../viewmodels/intercom/WhatsNewViewModel";

interface Props {
    /** The notes of the releases to show, newest first */
    notes: UpdaterReleaseNotes[];
    /** The picture the app was built with; see BundledPicture.ts */
    picture?: BundledPicture;
    onFinished: () => void;
}

/**
 * "What's new", in a dialog whose picture runs to its edges (see `.mx_IntercomWhatsNewDialog`
 * in res/themes/intercom/css/_flat.pcss): shown once after an update (WhatsNew.ts), and from
 * "What's new ›" of the update card for an update that is offered. Escape closes it, as Got it
 * and Close do.
 */
export function WhatsNewDialog({ notes, picture, onFinished }: Props): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(() => new WhatsNewViewModel({ notes, picture, onDismiss: onFinished }));
    return (
        <BaseDialog
            className="mx_IntercomWhatsNewDialog"
            aria-label={_t("intercom|whats_new|title", { version: notes[0]?.version ?? "" })}
            onFinished={onFinished}
            hasCancel
            fixedWidth={false}
        >
            <WhatsNewView vm={vm} />
        </BaseDialog>
    );
}

/**
 * Shows the notes of releases in the dialog.
 * @param notes - the releases' notes, newest first
 * @param picture - the picture the app was built with
 * @returns when the dialog was put away
 */
export function showWhatsNewDialog(notes: UpdaterReleaseNotes[], picture?: BundledPicture): Promise<unknown> {
    return Modal.createDialog(WhatsNewDialog, { notes, picture }, "mx_IntercomWhatsNewDialog_wrapper").finished;
}
