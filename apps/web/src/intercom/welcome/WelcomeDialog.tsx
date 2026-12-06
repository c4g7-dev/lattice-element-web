/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import { type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { useCreateAutoDisposedViewModel, WelcomeView } from "@element-hq/web-shared-components";

import { _t } from "../../languageHandler";
import Modal from "../../Modal";
import BaseDialog from "../../components/views/dialogs/BaseDialog";
import { WelcomeViewModel } from "../../viewmodels/intercom/WelcomeViewModel";
import { renderIntercomAvatar } from "../Avatar";
import { type LatticeWelcome } from "./LatticeWelcome";

interface Props {
    client: MatrixClient;
    space: Room;
    /** Values to show instead of the space's own: the editor's preview */
    welcome?: LatticeWelcome;
    onFinished: () => void;
}

/**
 * The welcome screen of a space, in a dialog that has no frame of its own (see
 * `.mx_IntercomWelcomeDialog` in res/themes/intercom/css/_flat.pcss): the view has its title and
 * close button. Escape and a click outside close it, as Got it and Close do.
 */
export function WelcomeDialog({ client, space, welcome, onFinished }: Props): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(
        () => new WelcomeViewModel({ client, spaceId: space.roomId, welcome, onFinished }),
    );
    return (
        <BaseDialog
            className="mx_IntercomWelcomeDialog"
            aria-label={_t("intercom|welcome|title", { name: space.name || _t("common|unnamed_space") })}
            onFinished={onFinished}
            hasCancel
            fixedWidth={false}
        >
            <WelcomeView vm={vm} renderAvatar={renderIntercomAvatar} />
        </BaseDialog>
    );
}

/**
 * Shows the welcome screen of a space.
 * @param welcome - values to show instead of the space's own (the editor's preview)
 * @returns when the dialog was put away
 */
export function showWelcomeDialog(client: MatrixClient, space: Room, welcome?: LatticeWelcome): Promise<unknown> {
    return Modal.createDialog(WelcomeDialog, { client, space, welcome }, "mx_IntercomWelcomeDialog_wrapper").finished;
}
