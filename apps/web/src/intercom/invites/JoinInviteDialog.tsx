/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { type JSX } from "react";
import { JoinInviteView, useCreateAutoDisposedViewModel } from "@element-hq/web-shared-components";

import { _t } from "../../languageHandler";
import Modal from "../../Modal";
import BaseDialog from "../../components/views/dialogs/BaseDialog";
import { MatrixClientPeg } from "../../MatrixClientPeg";
import { JoinInviteViewModel } from "../../viewmodels/intercom/JoinInviteViewModel";

interface Props {
    /** The link to start with */
    url?: string;
    onFinished: () => void;
}

/** "Join with an invite link". */
export function JoinInviteDialog({ url, onFinished }: Readonly<Props>): JSX.Element {
    const vm = useCreateAutoDisposedViewModel(
        () => new JoinInviteViewModel({ client: MatrixClientPeg.safeGet(), initialValue: url, onFinished }),
    );
    return (
        <BaseDialog
            className="mx_LatticeJoinInviteDialog"
            title={_t("intercom|invites|join_title")}
            onFinished={onFinished}
            hasCancel
            fixedWidth={false}
        >
            <JoinInviteView vm={vm} />
        </BaseDialog>
    );
}

/**
 * Shows "Join with an invite link", filled in with `url` where one is given (a link clicked in a
 * message, or `lattice://invite?url=…`).
 */
export function showJoinInviteDialog(url?: string): void {
    Modal.createDialog(JoinInviteDialog, { url }, "mx_LatticeJoinInviteDialog_wrapper");
}
